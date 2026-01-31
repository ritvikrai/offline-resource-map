/**
 * Service Worker for Offline-First Map Application
 * Caches static assets and map tiles for offline use
 */

const CACHE_NAME = 'offline-map-v1';
const TILE_CACHE_NAME = 'map-tiles-v1';

// Static assets to cache
const STATIC_ASSETS = [
    '/',
    '/index.html',
    '/js/app.js',
    '/js/database.js',
    '/js/sync.js',
    '/manifest.json',
    'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
    'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'
];

// Install event - cache static assets
self.addEventListener('install', (event) => {
    console.log('[SW] Installing service worker...');
    
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) => {
                console.log('[SW] Caching static assets');
                return cache.addAll(STATIC_ASSETS);
            })
            .then(() => {
                console.log('[SW] Static assets cached');
                return self.skipWaiting();
            })
            .catch((error) => {
                console.error('[SW] Failed to cache assets:', error);
            })
    );
});

// Activate event - clean up old caches
self.addEventListener('activate', (event) => {
    console.log('[SW] Activating service worker...');
    
    event.waitUntil(
        caches.keys()
            .then((cacheNames) => {
                return Promise.all(
                    cacheNames
                        .filter((name) => name !== CACHE_NAME && name !== TILE_CACHE_NAME)
                        .map((name) => {
                            console.log('[SW] Deleting old cache:', name);
                            return caches.delete(name);
                        })
                );
            })
            .then(() => {
                console.log('[SW] Service worker activated');
                return self.clients.claim();
            })
    );
});

// Fetch event - serve from cache, fallback to network
self.addEventListener('fetch', (event) => {
    const url = new URL(event.request.url);
    
    // Handle map tile requests specially
    if (url.hostname.includes('tile.openstreetmap.org')) {
        event.respondWith(handleTileRequest(event.request));
        return;
    }
    
    // Handle other requests with cache-first strategy
    event.respondWith(handleRequest(event.request));
});

/**
 * Handle regular requests with cache-first strategy
 */
async function handleRequest(request) {
    // Try cache first
    const cachedResponse = await caches.match(request);
    
    if (cachedResponse) {
        // Return cached response and update cache in background
        updateCache(request);
        return cachedResponse;
    }
    
    // Not in cache, try network
    try {
        const networkResponse = await fetch(request);
        
        // Cache successful responses
        if (networkResponse.ok) {
            const cache = await caches.open(CACHE_NAME);
            cache.put(request, networkResponse.clone());
        }
        
        return networkResponse;
    } catch (error) {
        // Network failed, return offline fallback
        console.log('[SW] Network request failed:', request.url);
        return createOfflineResponse();
    }
}

/**
 * Handle map tile requests with tile-specific caching
 */
async function handleTileRequest(request) {
    // Try cache first
    const cache = await caches.open(TILE_CACHE_NAME);
    const cachedResponse = await cache.match(request);
    
    if (cachedResponse) {
        return cachedResponse;
    }
    
    // Not in cache, try network
    try {
        const networkResponse = await fetch(request);
        
        if (networkResponse.ok) {
            // Cache the tile for offline use
            cache.put(request, networkResponse.clone());
            
            // Limit tile cache size
            limitTileCacheSize(cache);
        }
        
        return networkResponse;
    } catch (error) {
        // Return a placeholder tile for offline
        return createPlaceholderTile();
    }
}

/**
 * Update cache in background (stale-while-revalidate)
 */
async function updateCache(request) {
    try {
        const cache = await caches.open(CACHE_NAME);
        const networkResponse = await fetch(request);
        
        if (networkResponse.ok) {
            cache.put(request, networkResponse);
        }
    } catch (error) {
        // Silent fail - we already have cached version
    }
}

/**
 * Limit tile cache size to prevent storage issues
 */
async function limitTileCacheSize(cache, maxTiles = 500) {
    const keys = await cache.keys();
    
    if (keys.length > maxTiles) {
        // Remove oldest tiles (FIFO)
        const tilesToDelete = keys.slice(0, keys.length - maxTiles);
        
        for (const key of tilesToDelete) {
            await cache.delete(key);
        }
        
        console.log(`[SW] Cleaned ${tilesToDelete.length} old tiles from cache`);
    }
}

/**
 * Create offline response for when network is unavailable
 */
function createOfflineResponse() {
    return new Response(
        JSON.stringify({ error: 'offline', message: 'You are currently offline' }),
        {
            status: 503,
            headers: { 'Content-Type': 'application/json' }
        }
    );
}

/**
 * Create placeholder tile for offline map display
 */
function createPlaceholderTile() {
    // Return a simple gray tile as SVG
    const svg = `
        <svg xmlns="http://www.w3.org/2000/svg" width="256" height="256">
            <rect width="256" height="256" fill="#e0e0e0"/>
            <text x="128" y="128" text-anchor="middle" fill="#999" font-size="12">
                Offline
            </text>
        </svg>
    `;
    
    return new Response(svg, {
        headers: { 'Content-Type': 'image/svg+xml' }
    });
}

// Listen for messages from the main app
self.addEventListener('message', (event) => {
    if (event.data.type === 'CLEAR_TILE_CACHE') {
        caches.delete(TILE_CACHE_NAME)
            .then(() => {
                console.log('[SW] Tile cache cleared');
                event.ports[0].postMessage({ success: true });
            });
    }
    
    if (event.data.type === 'GET_CACHE_STATS') {
        getCacheStats()
            .then((stats) => {
                event.ports[0].postMessage(stats);
            });
    }
});

/**
 * Get cache statistics
 */
async function getCacheStats() {
    const staticCache = await caches.open(CACHE_NAME);
    const tileCache = await caches.open(TILE_CACHE_NAME);
    
    const staticKeys = await staticCache.keys();
    const tileKeys = await tileCache.keys();
    
    return {
        staticAssets: staticKeys.length,
        cachedTiles: tileKeys.length
    };
}
