import express from 'express';
import helmet from 'helmet';


const app = express();

app.use(helmet());

app.get('/', (_req, res) => {
  res.json({ ok: true, service: 'mail' });
});

export default app;
