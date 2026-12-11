'use client';
import { useEffect } from 'react';
export default function OfflineSupport() {
  useEffect(()=>{
    if (import.meta.env.DEV || !('serviceWorker' in navigator)) return;
    void navigator.serviceWorker.register('/sw.js').catch(()=>{/* Local document persistence remains available if shell caching is blocked. */});
  },[]);
  return null;
}
