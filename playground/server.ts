import index from './index.html';

const server = Bun.serve({
  port: Number(process.env.PORT ?? 4173),
  development: true,
  routes: {
    '/': index,
  },
});

console.log(`layout playground: http://127.0.0.1:${server.port}`);
