import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';

const html = readFileSync(new URL('./index.html', import.meta.url));
const port = Number(process.env.PORT ?? 8099);

createServer((req, res) => {
  console.log(`backend: ${req.method} ${req.url}`);
  res.writeHead(200, {'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store'});
  res.end(html);
}).listen(port, () => console.log(`backend page server on http://localhost:${port}`));
