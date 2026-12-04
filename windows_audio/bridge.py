"""Loopback audio bridge for the local Interview Helper UI.

Binds only to IPv4 loopback and accepts WebSockets solely from the local Vite
origin. Audio is sent to that browser session, never saved or sent elsewhere.
"""
import base64
import hashlib
import json
import socket
import struct
import threading
import time
import warnings
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np
import soundcard as sc

HOST, PORT = '127.0.0.1', 18765
ORIGIN = 'http://localhost:5173'
MAX_MESSAGE = 65536
snapshot_lock = threading.Lock()
snapshot = {'question': '', 'answer': '', 'transcript': '', 'recording': False, 'updated': 0}
snapshot_owner = None


def get_snapshot():
    with snapshot_lock:
        return dict(snapshot)


def devices():
    return [d for d in sc.all_microphones(include_loopback=True) if d.isloopback]


def read_exact(sock, size):
    data = bytearray()
    while len(data) < size:
        part = sock.recv(size - len(data))
        if not part:
            raise EOFError()
        data.extend(part)
    return bytes(data)


def receive(sock):
    header = read_exact(sock, 2)
    if header[0] & 0x70 or not header[0] & 0x80 or not header[1] & 0x80:
        raise ValueError('Invalid frame')
    opcode, length = header[0] & 15, header[1] & 127
    if length == 126:
        length = struct.unpack('!H', read_exact(sock, 2))[0]
    elif length == 127:
        length = struct.unpack('!Q', read_exact(sock, 8))[0]
    if length > MAX_MESSAGE:
        raise ValueError('Frame too large')
    mask = read_exact(sock, 4)
    data = read_exact(sock, length)
    return opcode, bytes(byte ^ mask[i % 4] for i, byte in enumerate(data))


def make_frame(payload, opcode):
    n = len(payload)
    prefix = bytes([0x80 | opcode])
    if n < 126:
        return prefix + bytes([n]) + payload
    if n < 65536:
        return prefix + bytes([126]) + struct.pack('!H', n) + payload
    return prefix + bytes([127]) + struct.pack('!Q', n) + payload


class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def log_message(self, fmt, *args):
        pass

    def do_GET(self):
        global snapshot_owner
        if (self.path == '/snapshot' and not self.headers.get('Origin') and
                self.headers.get('Host') in (f'127.0.0.1:{PORT}', f'localhost:{PORT}')):
            data = get_snapshot()
            if time.time() - data['updated'] > 5:
                data = {'question': '', 'answer': '', 'transcript': '', 'recording': False, 'updated': 0}
            body = json.dumps(data, ensure_ascii=False).encode('utf-8')
            self.send_response(200)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Content-Length', str(len(body)))
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            self.wfile.write(body)
            return
        if self.path == '/health' and self.headers.get('Host') in (f'127.0.0.1:{PORT}', f'localhost:{PORT}'):
            body = b'{"service":"interview-helper-audio-bridge","status":"ready","version":2}'
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(body)))
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            self.wfile.write(body)
            return
        if (self.path not in ('/audio', '/mirror') or self.headers.get('Origin') != ORIGIN or
            self.headers.get('Host') not in (f'127.0.0.1:{PORT}', f'localhost:{PORT}') or
            self.headers.get('Upgrade', '').lower() != 'websocket' or
            self.headers.get('Sec-WebSocket-Version') != '13'):
            self.send_error(403)
            return
        key = self.headers.get('Sec-WebSocket-Key', '')
        try:
            if len(base64.b64decode(key, validate=True)) != 16:
                raise ValueError()
        except ValueError:
            self.send_error(400)
            return
        accept = base64.b64encode(hashlib.sha1((key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').encode('ascii')).digest()).decode('ascii')
        self.send_response(101, 'Switching Protocols')
        self.send_header('Upgrade', 'websocket')
        self.send_header('Connection', 'Upgrade')
        self.send_header('Sec-WebSocket-Accept', accept)
        self.end_headers()
        self.close_connection = True
        conn = self.connection
        lock = threading.Lock()
        stop = threading.Event()
        capture = None

        def send(payload, opcode=1):
            with lock:
                conn.sendall(make_frame(payload, opcode))

        def status(kind, **values):
            send(json.dumps({'type': kind, **values}, ensure_ascii=False).encode('utf-8'))

        def capture_audio(device):
            count = 0
            original = warnings.showwarning
            def warn(message, category, filename, lineno, file=None, line=None):
                nonlocal count
                if 'data discontinuity in recording' in str(message).lower():
                    count += 1
                else:
                    original(message, category, filename, lineno, file, line)
            try:
                with warnings.catch_warnings():
                    warnings.simplefilter('always')
                    warnings.showwarning = warn
                    with device.recorder(samplerate=48000) as recorder:
                        status('started', name=device.name)
                        while not stop.is_set():
                            data = recorder.record(numframes=1920)
                            if stop.is_set():
                                break
                            if data.shape[0] != 1920 or data.ndim != 2:
                                raise RuntimeError('Unexpected audio format')
                            mono = np.mean(data, axis=1).reshape(640, 3).mean(axis=1)
                            pcm = (np.clip(mono, -1, 1) * 32767).astype('<i2').tobytes()
                            send(pcm, 2)
                            if count:
                                status('discontinuity', count=count)
                                count = 0
            except (BrokenPipeError, ConnectionResetError, OSError):
                pass
            except Exception as error:
                try:
                    status('error', message=str(error))
                except OSError:
                    pass
            finally:
                stop.set()
                try:
                    conn.shutdown(socket.SHUT_RDWR)
                except OSError:
                    pass

        try:
            while True:
                opcode, payload = receive(conn)
                if opcode == 8:
                    break
                if opcode == 9:
                    send(payload, 10)
                    continue
                if opcode != 1:
                    raise ValueError('Text command required')
                command = json.loads(payload.decode('utf-8'))
                if self.path == '/mirror' and command.get('type') == 'snapshot':
                    if not all(isinstance(command.get(k), str) for k in ('question', 'answer', 'transcript')):
                        raise ValueError('Invalid snapshot')
                    with snapshot_lock:
                        snapshot.update({k: command[k][:12000] for k in ('question', 'answer', 'transcript')})
                        snapshot['recording'] = bool(command.get('recording'))
                        snapshot['updated'] = time.time()
                        snapshot_owner = conn
                elif self.path == '/audio' and command.get('type') == 'list' and capture is None:
                    status('devices', devices=[{'id': d.id, 'name': d.name} for d in devices()])
                elif self.path == '/audio' and command.get('type') == 'start' and capture is None:
                    device = next((d for d in devices() if d.id == command.get('id')), None)
                    if device is None:
                        status('error', message='设备不可用，请刷新设备列表。')
                        continue
                    capture = threading.Thread(target=capture_audio, args=(device,), daemon=True)
                    capture.start()
                elif command.get('type') == 'stop':
                    break
                else:
                    raise ValueError('Invalid command')
        except (EOFError, ConnectionError, OSError):
            pass
        except (ValueError, UnicodeError, json.JSONDecodeError) as error:
            try:
                status('error', message=str(error))
            except OSError:
                pass
        finally:
            stop.set()
            with snapshot_lock:
                if snapshot_owner is conn:
                    snapshot.update({'question': '', 'answer': '', 'transcript': '', 'recording': False, 'updated': 0})
                    snapshot_owner = None
            try:
                conn.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass


if __name__ == '__main__':
    print(f'Windows audio bridge listening on {HOST}:{PORT}; press Ctrl+C to stop.', flush=True)
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
