/**
 * Main Application - Offline-First Map with OpenStreetMap
 */

class OfflineMap {
    constructor() {
        this.map = null;
        this.db = null;
        this.syncManager = null;
        this.markers = new Map();
        this.selectedCategory = null;
        this.filters = {
            water: true,
            power: true,
            medical: true
        };

        this.categoryConfig = {
            water: { color: '#2196F3', emoji: '💧', label: 'Water Source' },
            power: { color: '#FF9800', emoji: '⚡', label: 'Power Station' },
            medical: { color: '#F44336', emoji: '🏥', label: 'Medical Facility' }
        };

        this.init();
    }

    /**
     * Initialize the application
     */
    async init() {
        try {
            // Initialize database
            this.db = new LocalDatabase();
            await this.db.init();
            console.log('✅ Database initialized');

            // Initialize sync manager
            this.syncManager = new SyncManager(this.db);
            this.syncManager.onStatusChange((status) => this.updateStatusUI(status));

            // Initialize map
            this.initMap();

            // Setup event listeners
            this.setupEventListeners();

            // Load existing pins
            await this.loadPins();

            // Update UI
            await this.updatePinCount();

            // Register service worker for offline support
            this.registerServiceWorker();

            console.log('✅ Application initialized');
        } catch (error) {
            console.error('❌ Failed to initialize:', error);
        }
    }

    /**
     * Initialize Leaflet map with OpenStreetMap
     */
    initMap() {
        // Default to a general location (can be changed to user's location)
        const defaultLocation = [40.7128, -74.0060]; // New York City
        
        this.map = L.map('map', {
            center: defaultLocation,
            zoom: 13,
            zoomControl: true
        });

        // Add OpenStreetMap tiles
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
            maxZoom: 19
        }).addTo(this.map);

        // Try to get user's location
        this.getUserLocation();

        // Map click handler
        this.map.on('click', (e) => this.handleMapClick(e));
    }

    /**
     * Get user's current location
     */
    getUserLocation() {
        if ('geolocation' in navigator) {
            navigator.geolocation.getCurrentPosition(
                (position) => {
                    const { latitude, longitude } = position.coords;
                    this.map.setView([latitude, longitude], 15);
                    console.log('📍 Located user at:', latitude, longitude);
                },
                (error) => {
                    console.log('📍 Could not get location:', error.message);
                },
                { enableHighAccuracy: true, timeout: 5000 }
            );
        }
    }

    /**
     * Setup event listeners
     */
    setupEventListeners() {
        // Category buttons
        document.querySelectorAll('.category-btn').forEach(btn => {
            btn.addEventListener('click', () => this.selectCategory(btn.dataset.category));
        });

        // Filter checkboxes
        ['water', 'power', 'medical'].forEach(category => {
            document.getElementById(`filter-${category}`).addEventListener('change', (e) => {
                this.filters[category] = e.target.checked;
                this.applyFilters();
            });
        });

        // Sync button
        document.getElementById('syncBtn').addEventListener('click', () => this.handleSync());

        // Keyboard shortcuts
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                this.deselectCategory();
            }
        });
    }

    /**
     * Select a category for pin placement
     */
    selectCategory(category) {
        // Toggle if same category clicked
        if (this.selectedCategory === category) {
            this.deselectCategory();
            return;
        }

        this.selectedCategory = category;
        
        // Update UI
        document.querySelectorAll('.category-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.category === category);
        });

        // Change cursor
        document.getElementById('map').style.cursor = 'crosshair';
    }

    /**
     * Deselect category
     */
    deselectCategory() {
        this.selectedCategory = null;
        document.querySelectorAll('.category-btn').forEach(btn => {
            btn.classList.remove('active');
        });
        document.getElementById('map').style.cursor = '';
    }

    /**
     * Handle map click - add pin if category selected
     */
    async handleMapClick(e) {
        if (!this.selectedCategory) return;

        const { lat, lng } = e.latlng;
        
        try {
            // Add pin to database
            const pin = await this.db.addPin({
                category: this.selectedCategory,
                latitude: lat,
                longitude: lng,
                notes: ''
            });

            // Add marker to map
            this.addMarker(pin);

            // Update count
            await this.updatePinCount();

            // Deselect category after placement
            this.deselectCategory();

            console.log('📍 Pin added:', pin);
        } catch (error) {
            console.error('❌ Failed to add pin:', error);
        }
    }

    /**
     * Load all pins from database
     */
    async loadPins() {
        try {
            const pins = await this.db.getAllPins();
            console.log(`📍 Loading ${pins.length} pins`);
            
            pins.forEach(pin => this.addMarker(pin));
        } catch (error) {
            console.error('❌ Failed to load pins:', error);
        }
    }

    /**
     * Create custom marker icon
     */
    createMarkerIcon(category) {
        const config = this.categoryConfig[category];
        
        return L.divIcon({
            className: 'custom-div-icon',
            html: `<div class="custom-marker marker-${category}">
                     <span>${config.emoji}</span>
                   </div>`,
            iconSize: [32, 32],
            iconAnchor: [16, 32],
            popupAnchor: [0, -32]
        });
    }

    /**
     * Add marker to map
     */
    addMarker(pin) {
        const icon = this.createMarkerIcon(pin.category);
        const config = this.categoryConfig[pin.category];
        
        const marker = L.marker([pin.latitude, pin.longitude], { icon })
            .addTo(this.map);

        // Create popup content
        const popupContent = this.createPopupContent(pin, config);
        marker.bindPopup(popupContent);

        // Store marker reference
        this.markers.set(pin.id, { marker, pin });

        // Apply current filters
        if (!this.filters[pin.category]) {
            marker.setOpacity(0);
            marker.getElement()?.style.setProperty('pointer-events', 'none');
        }
    }

    /**
     * Create popup content for marker
     */
    createPopupContent(pin, config) {
        const date = new Date(pin.createdAt).toLocaleDateString();
        const syncStatus = pin.synced ? '✅ Synced' : '⏳ Pending sync';
        
        const div = document.createElement('div');
        div.className = 'pin-popup';
        div.innerHTML = `
            <h4>${config.emoji} ${config.label}</h4>
            <p><strong>Coordinates:</strong><br>${pin.latitude.toFixed(5)}, ${pin.longitude.toFixed(5)}</p>
            <p><strong>Added:</strong> ${date}</p>
            <p><strong>Status:</strong> ${syncStatus}</p>
            <button class="delete-btn" data-id="${pin.id}">🗑️ Delete Pin</button>
        `;

        // Add delete handler
        div.querySelector('.delete-btn').addEventListener('click', () => {
            this.deletePin(pin.id);
        });

        return div;
    }

    /**
     * Delete a pin
     */
    async deletePin(pinId) {
        try {
            // Remove from database
            await this.db.deletePin(pinId);

            // Remove marker from map
            const markerData = this.markers.get(pinId);
            if (markerData) {
                this.map.removeLayer(markerData.marker);
                this.markers.delete(pinId);
            }

            // Update count
            await this.updatePinCount();

            console.log('🗑️ Pin deleted:', pinId);
        } catch (error) {
            console.error('❌ Failed to delete pin:', error);
        }
    }

    /**
     * Apply category filters
     */
    applyFilters() {
        this.markers.forEach(({ marker, pin }) => {
            const visible = this.filters[pin.category];
            
            if (visible) {
                marker.setOpacity(1);
                marker.getElement()?.style.setProperty('pointer-events', 'auto');
            } else {
                marker.setOpacity(0);
                marker.getElement()?.style.setProperty('pointer-events', 'none');
            }
        });
    }

    /**
     * Update pin count display
     */
    async updatePinCount() {
        const stats = await this.db.getStats();
        const total = stats.totalPins;
        const unsynced = stats.unsyncedPins;
        
        let text = `${total} pin${total !== 1 ? 's' : ''}`;
        if (unsynced > 0) {
            text += ` (${unsynced} pending)`;
        }
        
        document.getElementById('pinCount').textContent = text;
    }

    /**
     * Update status UI
     */
    updateStatusUI(status) {
        const indicator = document.getElementById('statusIndicator');
        const statusText = document.getElementById('statusText');
        const syncBtn = document.getElementById('syncBtn');

        indicator.classList.remove('offline', 'syncing');
        
        if (!status.isOnline) {
            indicator.classList.add('offline');
            statusText.textContent = 'Offline';
            syncBtn.disabled = true;
        } else if (status.isSyncing) {
            indicator.classList.add('syncing');
            statusText.textContent = 'Syncing...';
            syncBtn.disabled = true;
        } else {
            statusText.textContent = 'Online';
            syncBtn.disabled = false;
        }
    }

    /**
     * Handle manual sync
     */
    async handleSync() {
        const result = await this.syncManager.forceSync();
        
        if (result.success) {
            await this.updatePinCount();
            
            // Refresh markers to show sync status
            await this.refreshMarkers();
        }
    }

    /**
     * Refresh all markers (to update sync status in popups)
     */
    async refreshMarkers() {
        // Remove all markers
        this.markers.forEach(({ marker }) => {
            this.map.removeLayer(marker);
        });
        this.markers.clear();

        // Reload pins
        await this.loadPins();
    }

    /**
     * Register service worker for offline caching
     */
    async registerServiceWorker() {
        if ('serviceWorker' in navigator) {
            try {
                const registration = await navigator.serviceWorker.register('sw.js');
                console.log('✅ Service Worker registered:', registration.scope);
            } catch (error) {
                console.log('⚠️ Service Worker registration failed:', error);
            }
        }
    }

    /**
     * Export data for backup
     */
    async exportData() {
        const data = await this.db.exportData();
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        
        const a = document.createElement('a');
        a.href = url;
        a.download = `map-pins-${new Date().toISOString().split('T')[0]}.json`;
        a.click();
        
        URL.revokeObjectURL(url);
    }
}

// Initialize app when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    window.app = new OfflineMap();
});
