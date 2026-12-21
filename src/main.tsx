import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { isDockWindow } from './platform/dock.js';
import { App } from './ui/App.js';
import { Dock } from './ui/dock/Dock.js';
import './ui/styles/victor.css';
import './ui/styles/shell.css';
import './ui/styles/app.css';
import './ui/styles/projects.css';
import './ui/styles/glass.css';

const container = document.getElementById('victor-root');
if (!container) {
  throw new Error('Victor: #victor-root container is missing from index.html');
}

/**
 * One bundle, two windows.
 *
 * The shell opens the dock at `index.html#dock`, and that hash is the whole
 * of the difference. A second HTML entry point would mean a second Vite
 * input, a second build and a second copy of the shared code, all to render
 * one component.
 *
 * The dock's stylesheet is imported only on that branch, because it makes
 * the page background transparent - which is right for a floating window
 * over the desktop and wrong for the application.
 */
const dock = isDockWindow();

if (dock) {
  document.documentElement.classList.add('hx-dockwin');
  void import('./ui/styles/dock.css');
}

createRoot(container).render(<StrictMode>{dock ? <Dock /> : <App />}</StrictMode>);
