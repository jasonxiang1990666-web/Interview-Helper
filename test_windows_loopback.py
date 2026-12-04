import sys
import time
import warnings
import numpy as np
import soundcard as sc

warning_count = 0
original_warning = warnings.showwarning
def report_warning(message, category, filename, lineno, file=None, line=None):
    global warning_count
    if 'data discontinuity in recording' in str(message).lower():
        warning_count += 1
    else:
        original_warning(message, category, filename, lineno, file, line)
warnings.showwarning = report_warning
warnings.simplefilter('always')

print('Available playback loopback devices:')
devices = [d for d in sc.all_microphones(include_loopback=True) if d.isloopback]
for index, device in enumerate(devices):
    print(f'[{index}] {device.name}')
if not devices:
    sys.exit('No playback loopback devices were found.')
try:
    choice = int(input('Choose the number for ZG2 Hands-Free AG Audio: '))
except ValueError:
    sys.exit('Please enter a device number.')
if choice < 0 or choice >= len(devices):
    sys.exit('Invalid device number.')
device = devices[choice]
print(f'Testing: {device.name}')
print('Ask the other person to speak for the next 15 seconds.')
print('Only sound levels are displayed; no audio is saved or transmitted.')
peak = 0.0
frames = 0
start = time.monotonic()
next_report = start + 1
current_peak = 0.0
with device.recorder(samplerate=48000) as recorder:
    while time.monotonic() - start < 15:
        audio = recorder.record(numframes=None)
        if audio.size:
            frames += len(audio)
            current_peak = max(current_peak, float(np.max(np.abs(audio))))
            peak = max(peak, current_peak)
        now = time.monotonic()
        if now >= next_report:
            print(f'{now-start:04.1f}s peak: {current_peak:.5f}; discontinuities: {warning_count}', flush=True)
            next_report = now + 1
            current_peak = 0.0
        time.sleep(0.02)
print(f'Maximum peak: {peak:.5f}; audio frames: {frames}; discontinuities: {warning_count}')
if peak > 0.0001:
    print('RESULT: audio signal detected on this playback device.')
else:
    print('RESULT: no significant audio detected; this may be inconclusive if recording is discontinuous.')
if warning_count:
    print('WARNING: Audio was discontinuous; this test cannot establish reliable audio quality.')
