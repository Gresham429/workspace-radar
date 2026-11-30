import { handleHookEvent } from './hook-handler.mjs';

function readStdin(timeoutMs = 1500) {
  return new Promise((resolve) => {
    let data = '';
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };

    const timer = setTimeout(() => finish(data), timeoutMs);
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      data += chunk;
    });
    process.stdin.on('end', () => {
      clearTimeout(timer);
      finish(data);
    });
    process.stdin.on('error', () => {
      clearTimeout(timer);
      finish(data);
    });
  });
}

async function main() {
  try {
    const rawText = await readStdin();
    if (rawText && rawText.trim()) {
      const payload = JSON.parse(rawText);
      handleHookEvent(payload);
    }
  } catch {
    // Never block agent tool execution on hook parsing or IO issues
  }
  process.stdout.write('{}\n');
}

main();
