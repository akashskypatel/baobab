const lines = readline();
let started = false;
let sequence = 0;

function readline() {
  let pending = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    pending += chunk;
    for (;;) {
      const newline = pending.indexOf('\n');
      if (newline < 0) break;
      const line = pending.slice(0, newline);
      pending = pending.slice(newline + 1);
      handle(JSON.parse(line));
    }
  });
  return true;
}

function handle(command) {
  if (command.kind === 'start' && !started) {
    started = true;
    send('started', command);
  } else if (command.kind === 'status' && started) {
    if (process.argv.includes('--withhold-status')) return;
    send('progress', command);
  } else if (command.kind === 'cancel' && started) {
    send('cancel-accepted', command);
    // Deliberately stay alive: acknowledgement is not process-stop evidence.
  } else if (command.kind === 'finish' && started) {
    process.stdout.write(`${JSON.stringify({
      protocol: 'baobab-training-worker', version: 1,
      sessionId: command.sessionId, jobId: command.jobId, attempt: command.attempt,
      sequence: sequence++, kind: 'completed', payload: {},
    })}\n`, () => process.exit(0));
  }
}

function send(kind, command) {
  process.stdout.write(`${JSON.stringify({
    protocol: 'baobab-training-worker', version: 1,
    sessionId: command.sessionId, jobId: command.jobId, attempt: command.attempt,
    sequence: sequence++, kind, payload: {},
  })}\n`);
}
