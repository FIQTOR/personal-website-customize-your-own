import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import Layout from './components/Layout';
import Home from './pages/Home';
import NotFound from './pages/NotFound';
import './styles/site.css';

/**
 * Route table. `/kanban` deliberately does not exist in v3.
 * `lazy` keeps secondary pages (Projects, Certificates, Career, Contact,
 * ProjectDetail) out of the initial `/` bundle.
 */
const router = createBrowserRouter([
  {
    path: '/',
    element: <Layout />,
    children: [
      { index: true, element: <Home /> },
      {
        path: 'projects',
        lazy: async () => ({ Component: (await import('./pages/Projects')).default }),
      },
      {
        // Case-study pages. Deliberately a single lazy route rather than an
        // eager import: the page renders one project from data the Projects
        // list has already loaded, so it stays out of the initial bundle.
        path: 'projects/:slug',
        lazy: async () => ({ Component: (await import('./pages/ProjectDetail')).default }),
      },
      {
        path: 'certificates',
        lazy: async () => ({ Component: (await import('./pages/Certificates')).default }),
      },
      {
        path: 'career',
        lazy: async () => ({ Component: (await import('./pages/Career')).default }),
      },
      {
        path: 'contact',
        lazy: async () => ({ Component: (await import('./pages/Contact')).default }),
      },
      { path: '*', element: <NotFound /> },
    ],
  },
]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
