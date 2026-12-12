import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { assertFieldConfig } from './config/fields';
import './index.css';
import { assertRankConfig } from './config/ranks';

// Fail loudly at startup if fields.ts is inconsistent with the DB schema.
assertFieldConfig();
assertRankConfig();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
