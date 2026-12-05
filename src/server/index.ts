import { startServer } from './server';

const host = process.env.HOST || '0.0.0.0';
const srv = await startServer({ port: Number(process.env.PORT) || 3000, host });
console.log(`Tank Arena listening on ${host}:${srv.port}`);
