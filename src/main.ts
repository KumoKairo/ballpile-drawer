import { BallpileApp } from './apps/ballpile/app';

const app = new BallpileApp();
app.start().catch((err: unknown) => {
  console.error(err);
  const hint = document.querySelector('.hint');
  if (hint) hint.textContent = 'Failed to load the pose library.';
});
