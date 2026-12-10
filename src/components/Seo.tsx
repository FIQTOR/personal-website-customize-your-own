import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import {
  buildSeoConfig,
  buildJsonLd,
  canonicalFor,
  routeByPath,
  ROUTES,
  type RouteSeo,
} from '../config/Seo';

/**
 * Runtime <head> management for SPA navigation. The build-time plugin bakes
 * the initial tags into every prerendered route; this component updates those
 * existing tags in place on route changes so there are never duplicate nodes.
 */
const cfg = buildSeoConfig({
  VITE_DOMAIN: import.meta.env.VITE_DOMAIN,
  VITE_GA_ID: import.meta.env.VITE_GA_ID,
  VITE_GOOGLE_SITE_VERIFICATION: import.meta.env.VITE_GOOGLE_SITE_VERIFICATION,
});

const NOT_FOUND: RouteSeo = {
  path: '/404',
  label: 'Not Found',
  crumb: 'Not found',
  title: `Page Not Found | ${cfg.brand}`,
  description: `This URL does not exist on ${new URL(cfg.origin).hostname}. Return to the homepage or report the broken link.`,
  keywords: [],
  priority: '0',
  changefreq: 'yearly',
  noindex: true,
};

function upsertMeta(selector: string, attrs: Record<string, string>) {
  let el = document.head.querySelector<HTMLMetaElement>(selector);
  if (!el) {
    el = document.createElement('meta');
    document.head.appendChild(el);
  }
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
}

function upsertLink(selector: string, attrs: Record<string, string>) {
  let el = document.head.querySelector<HTMLLinkElement>(selector);
  if (!el) {
    el = document.createElement('link');
    document.head.appendChild(el);
  }
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
}

export function Seo() {
  const { pathname } = useLocation();
  const route = routeByPath(pathname) ?? NOT_FOUND;
  const canonical = canonicalFor(cfg, route.path);

  useEffect(() => {
    document.title = route.title;
    upsertMeta('meta[name="description"]', { name: 'description', content: route.description });
    upsertMeta('meta[name="keywords"]', { name: 'keywords', content: route.keywords.join(', ') });
    upsertMeta('meta[name="robots"]', {
      name: 'robots',
      content: route.noindex ? 'noindex,nofollow' : 'index,follow,max-image-preview:large',
    });
    if (cfg.googleSiteVerification) {
      upsertMeta('meta[name="google-site-verification"]', {
        name: 'google-site-verification',
        content: cfg.googleSiteVerification,
      });
    }

    upsertLink('link[rel="canonical"]', { rel: 'canonical', href: canonical });
    upsertLink('link[rel="alternate"][hreflang="x-default"]', {
      rel: 'alternate',
      hreflang: 'x-default',
      href: canonical,
    });

    upsertMeta('meta[property="og:type"]', {
      property: 'og:type',
      content: route.path === '/' ? 'profile' : 'website',
    });
    upsertMeta('meta[property="og:site_name"]', { property: 'og:site_name', content: cfg.brand });
    upsertMeta('meta[property="og:url"]', { property: 'og:url', content: canonical });
    upsertMeta('meta[property="og:title"]', { property: 'og:title', content: route.title });
    upsertMeta('meta[property="og:description"]', { property: 'og:description', content: route.description });
    upsertMeta('meta[property="og:image"]', { property: 'og:image', content: cfg.origin + cfg.image.url });
    upsertMeta('meta[property="og:image:secure_url"]', {
      property: 'og:image:secure_url',
      content: cfg.origin + cfg.image.url,
    });
    upsertMeta('meta[property="og:image:type"]', { property: 'og:image:type', content: cfg.image.type });
    upsertMeta('meta[property="og:image:width"]', {
      property: 'og:image:width',
      content: String(cfg.image.width),
    });
    upsertMeta('meta[property="og:image:height"]', {
      property: 'og:image:height',
      content: String(cfg.image.height),
    });
    upsertMeta('meta[property="og:image:alt"]', { property: 'og:image:alt', content: cfg.image.alt });

    upsertMeta('meta[name="twitter:card"]', { name: 'twitter:card', content: 'summary_large_image' });
    upsertMeta('meta[name="twitter:site"]', { name: 'twitter:site', content: cfg.twitter });
    upsertMeta('meta[name="twitter:creator"]', { name: 'twitter:creator', content: cfg.twitter });
    upsertMeta('meta[name="twitter:title"]', { name: 'twitter:title', content: route.title });
    upsertMeta('meta[name="twitter:description"]', { name: 'twitter:description', content: route.description });
    upsertMeta('meta[name="twitter:image"]', { name: 'twitter:image', content: cfg.origin + cfg.image.url });
    upsertMeta('meta[name="twitter:image:alt"]', { name: 'twitter:image:alt', content: cfg.image.alt });

    let ld = document.head.querySelector<HTMLScriptElement>('script[type="application/ld+json"]');
    if (!ld) {
      ld = document.createElement('script');
      ld.type = 'application/ld+json';
      document.head.appendChild(ld);
    }
    ld.textContent = JSON.stringify(buildJsonLd(cfg, route));
  }, [route, canonical]);

  return null;
}

/** Absolute URL helper shared by the UI (e.g. share buttons). */
export const siteOrigin = cfg.origin;

/** Every public route — used by the sitemap/footer link list. */
export const SITE_ROUTES = ROUTES;
