import React from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from './App';
import { connectAuthToApiClient } from './lib/auth-store';
import './index.css';

// Lets an unexpected 401 from any request end the session once, instead of every open
// query failing with its own error.
connectAuthToApiClient();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // A master list does not change while someone is looking at it, and refetching on
      // every window focus makes a data-entry panel flicker mid-typing.
      refetchOnWindowFocus: false,
      staleTime: 30_000,
      retry: 1,
    },
  },
});

const root = document.getElementById('root');
if (!root) throw new Error('index.html has no #root');

createRoot(root).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </React.StrictMode>,
);
