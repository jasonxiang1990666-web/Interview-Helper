import base64
import importlib.util
import http.client
import json
import socket
import struct
import sys
import threading
import time
import types
import unittest

import numpy as np

class FakeRecorder:
    def __enter__(self): return self
    def __exit__(self, *args): pass
    def record(self, numframes):
        time.sleep(0.04)
        return np.full((numframes, 2), 0.25, dtype=np.float32)

class FakeDevice:
    id = 'test-device'
    name = 'Fake speaker'
    isloopback = True
    def recorder(self, samplerate):
        assert samplerate == 48000
        return FakeRecorder()

sys.modules['soundcard'] = types.SimpleNamespace(all_microphones=lambda **kw: [FakeDevice()])
spec = importlib.util.spec_from_file_location('audio_bridge', 'windows_audio/bridge.py')
bridge = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bridge)

class Tests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = bridge.ThreadingHTTPServer(('127.0.0.1', 0), bridge.Handler)
        bridge.PORT = cls.server.server_port
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
    def connect(self, origin):
        sock = socket.create_connection(('127.0.0.1', bridge.PORT), timeout=3)
        key = base64.b64encode(b'0123456789abcdef').decode()
        request = f'GET /audio HTTP/1.1\r\nHost: 127.0.0.1:{bridge.PORT}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: {key}\r\nOrigin: {origin}\r\n\r\n'
        sock.sendall(request.encode())
        response = b''
        while b'\r\n\r\n' not in response:
            response += sock.recv(1)
        return sock, response
    def send(self, sock, command):
        p = json.dumps(command).encode()
        mask = b'abcd'
        sock.sendall(bytes([0x81, 0x80 | len(p)]) + mask + bytes(x ^ mask[i % 4] for i, x in enumerate(p)))
    def receive(self, sock):
        head = bridge.read_exact(sock, 2)
        length = head[1] & 127
        if length == 126: length = struct.unpack('!H', bridge.read_exact(sock, 2))[0]
        return head[0] & 15, bridge.read_exact(sock, length)
    def test_origin_and_audio(self):
        sock, response = self.connect('https://untrusted.example')
        self.assertIn(b'403', response)
        sock.close()
        sock, response = self.connect(bridge.ORIGIN)
        self.assertIn(b'101', response)
        self.send(sock, {'type':'list'})
        _, data = self.receive(sock)
        self.assertEqual(json.loads(data)['devices'][0]['id'], 'test-device')
        self.send(sock, {'type':'start', 'id':'test-device'})
        _, data = self.receive(sock)
        self.assertEqual(json.loads(data)['type'], 'started')
        opcode, data = self.receive(sock)
        self.assertEqual(opcode, 2)
        self.assertEqual(len(data), 1280)
        self.assertTrue(np.all(np.frombuffer(data, dtype='<i2') == 8191))
        self.send(sock, {'type':'stop'})
        sock.close()

    def test_health_identifies_bridge(self):
        conn = http.client.HTTPConnection('127.0.0.1', bridge.PORT, timeout=3)
        conn.request('GET', '/health')
        response = conn.getresponse()
        self.assertEqual(response.status, 200)
        self.assertEqual(json.loads(response.read())['service'], 'interview-helper-audio-bridge')
        conn.close()

    def test_snapshot_mirrors_live_content_and_blocks_origins(self):
        conn = http.client.HTTPConnection('127.0.0.1', bridge.PORT, timeout=3)
        conn.request('GET', '/snapshot', headers={'Origin': 'https://untrusted.example'})
        self.assertEqual(conn.getresponse().status, 403)
        conn.close()

        sock, response = self.connect(bridge.ORIGIN)
        self.assertIn(b'101', response)
        # Open a dedicated mirror path rather than the audio capture path.
        sock.close()
        sock = socket.create_connection(('127.0.0.1', bridge.PORT), timeout=3)
        key = base64.b64encode(b'0123456789abcdef').decode()
        request = f'GET /mirror HTTP/1.1\r\nHost: 127.0.0.1:{bridge.PORT}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: {key}\r\nOrigin: {bridge.ORIGIN}\r\n\r\n'
        sock.sendall(request.encode())
        response = b''
        while b'\r\n\r\n' not in response: response += sock.recv(1)
        self.assertIn(b'101', response)
        self.send(sock, {'type': 'snapshot', 'question': 'Q', 'answer': 'A', 'transcript': 'T', 'recording': True})
        time.sleep(0.05)
        conn = http.client.HTTPConnection('127.0.0.1', bridge.PORT, timeout=3)
        conn.request('GET', '/snapshot')
        data = json.loads(conn.getresponse().read())
        self.assertEqual((data['question'], data['answer'], data['transcript']), ('Q', 'A', 'T'))
        self.assertTrue(data['recording'])
        conn.close()
        with bridge.snapshot_lock:
            bridge.snapshot['updated'] = 1
        conn = http.client.HTTPConnection('127.0.0.1', bridge.PORT, timeout=3)
        conn.request('GET', '/snapshot')
        self.assertEqual(json.loads(conn.getresponse().read())['answer'], '')
        conn.close()
        sock.close()

if __name__ == '__main__':
    unittest.main()
