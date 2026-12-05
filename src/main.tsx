import '@fontsource-variable/inter';
import './index.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerDataService } from '@/services/dataService';
import { createFutureApiAdapter } from '@/services/futureApiAdapter';
import { createMockAdapter } from '@/services/mockAdapter';
import { App } from './App';

// The only place that knows which adapter is active.
registerDataService(
  import.meta.env.VITE_DATA_SOURCE === 'api'
    ? createFutureApiAdapter({ baseUrl: import.meta.env.VITE_API_BASE_URL ?? '' })
    : createMockAdapter(),
);

const container = document.getElementById('root');
if (container === null) {
  throw new Error('Root element #root is missing from index.html');
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
