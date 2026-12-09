import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/admin.css';
import { App } from './App';

const mountEl =
  document.getElementById('root') ?? document.getElementById('admin-root');

if (mountEl) {
  createRoot(mountEl).render(
    <StrictMode>
      <App />
    </StrictMode>
  );
}
