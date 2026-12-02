import React from 'react';
import ReactDOM from 'react-dom';

export interface MfeManifest {
  apiBaseUrl: string;
  remotes: {
    catalog_mfe: { url: string; module: string };
    orders_mfe: { url: string; module: string };
  };
}

export async function fetchMfeManifest(manifestPath = '/mfe-manifest.json'): Promise<MfeManifest> {
  const res = await fetch(`${manifestPath}?t=${Date.now()}`, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Failed to load MFE manifest (${res.status})`);
  }
  return res.json();
}

export function loadDynamicRemote<T = React.ComponentType<any>>(
  remoteUrl: string,
  exposedModule: string,
): React.LazyExoticComponent<React.ComponentType<T>> {
  return React.lazy(async () => {
    const container = await import(/* @vite-ignore */ remoteUrl);
    if (typeof container.init === 'function') {
      const shareScope: Record<string, any> = (window as any).__federation_shared__?.default || {};
      if (!shareScope.react) {
        shareScope.react = {
          [React.version]: {
            get: () => () => React,
            loaded: 1,
            from: 'shell',
          },
        };
      }
      if (!shareScope['react-dom']) {
        shareScope['react-dom'] = {
          [ReactDOM.version]: {
            get: () => () => ReactDOM,
            loaded: 1,
            from: 'shell',
          },
        };
      }
      await container.init(shareScope);
    }
    const factory = await container.get(exposedModule);
    const Module = factory();
    return { default: Module.default || Module };
  });
}
