import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App.js';
import './ui/styles/victor.css';
import './ui/styles/shell.css';
import './ui/styles/app.css';
import './ui/styles/projects.css';
import './ui/styles/glass.css';

const container = document.getElementById('victor-root');
if (!container) {
  throw new Error('Victor: #victor-root container is missing from index.html');
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
