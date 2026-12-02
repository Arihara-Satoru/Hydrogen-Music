// Generate and inspect the fixture with the development binary; exercise the release binary in between.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const full = require('ffmpeg-static');
const platform = { win32: 'win', darwin: 'mac', linux: 'linux' }[process.platform];
const slim = path.resolve(__dirname, '../../resources/ffmpeg', `${platform}-${process.arch}`,
  process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'hydrogen-video-'));
function run(binary, args) {
  execFileSync(binary, ['-v', 'error', ...args], { cwd, stdio: 'inherit' });
}
try {
  run(full, ['-f', 'lavfi', '-i', 'color=size=64x64:rate=1', '-frames:v', '1', '-c:v', 'libx265', 'input.mp4']);
  run(slim, ['-i', 'input.mp4', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23',
    '-pix_fmt', 'yuv420p', '-movflags', 'faststart', '-an', 'output.mp4']);
  run(full, ['-xerror', '-c:v', 'h264', '-i', 'output.mp4', '-map', '0:v:0', '-f', 'null', '-']);
} finally {
  fs.rmSync(cwd, { recursive: true, force: true });
}
