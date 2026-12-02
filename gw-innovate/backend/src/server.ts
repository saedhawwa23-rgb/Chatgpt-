import { app } from './app.js';

const port = Number(process.env.PORT ?? 4100);
app.listen(port, () => console.log(`GW INNOVATE API listening on ${port}`));
