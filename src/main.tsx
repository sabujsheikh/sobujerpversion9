import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {installFetchAuthInterceptor} from './lib/fetchAuth';
import App from './App.tsx';
import './index.css';

installFetchAuthInterceptor();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
