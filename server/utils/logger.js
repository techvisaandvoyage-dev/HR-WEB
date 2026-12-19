const formatMessage = (level, msg) => {
  const ts = new Date().toISOString();
  return `[${ts}] [${level}] ${msg}`;
};

module.exports = {
  info: (msg, ...args) => console.log(formatMessage('INFO', msg), ...args),
  warn: (msg, ...args) => console.warn(formatMessage('WARN', msg), ...args),
  error: (msg, ...args) => console.error(formatMessage('ERROR', msg), ...args),
  debug: (msg, ...args) => {
    if (process.env.DEBUG === 'true') {
      console.log(formatMessage('DEBUG', msg), ...args);
    }
  }
};
