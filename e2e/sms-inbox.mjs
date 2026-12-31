// Plays the part of an SMS gateway: the API posts messages here, the tests read them back.
import { createServer } from 'node:http';

const inbox = new Map();

createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      const { to, text } = JSON.parse(body);
      inbox.set(to, text);
      res.end('ok');
    });
    return;
  }
  const text = inbox.get(url.searchParams.get('to'));
  res.statusCode = url.pathname === '/health' || text ? 200 : 404;
  res.end(text ?? '');
}).listen(3999, '127.0.0.1');
