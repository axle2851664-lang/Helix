import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './ui/App.js';
import './ui/axum.css';

/**
 * The browser build's entry point.
 *
 * A separate root id from the other assistant's, because the two can end up on
 * the same origin during development and a shared id would have them fighting
 * over one element.
 */
const container = document.getElementById('axum-root');
if (container === null) throw new Error('The page is missing its root element.');

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
