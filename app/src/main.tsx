import { Buffer } from 'buffer';
(window as any).Buffer = (window as any).Buffer ?? Buffer;
import React from 'react';
import ReactDOM from 'react-dom/client';
import { TonConnectUIProvider } from '@tonconnect/ui-react';
import { MANIFEST_URL } from './config';
import App from './App';
import './styles.css';
import { applyTheme } from './theme';

const tg = (window as any).Telegram?.WebApp;
tg?.ready?.();
tg?.expand?.();
applyTheme();

ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
        <TonConnectUIProvider manifestUrl={MANIFEST_URL}>
            <App />
        </TonConnectUIProvider>
    </React.StrictMode>,
);
