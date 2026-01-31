/**
 * Local-First JSON Database using IndexedDB
 * Provides offline storage with sync capability
 */

class LocalDatabase {
    constructor(dbName = 'OfflineMapDB', version = 1) {
        this.dbName = dbName;
        this.version = version;
        this.db = null;
        this.PINS_STORE = 'pins';
        this.SYNC_QUEUE_STORE = 'syncQueue';
        this.META_STORE = 'meta';
    }

    /**
     * Initialize the database
     */
    async init() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(this.dbName, this.version);

            request.onerror = () => reject(request.error);
            request.onsuccess = () => {
                this.db = request.result;
                resolve(this.db);
            };

            request.onupgradeneeded = (event) => {
                const db = event.target.result;

                // Pins store - main data
                if (!db.objectStoreNames.contains(this.PINS_STORE)) {
                    const pinsStore = db.createObjectStore(this.PINS_STORE, { keyPath: 'id' });
                    pinsStore.createIndex('category', 'category', { unique: false });
                    pinsStore.createIndex('createdAt', 'createdAt', { unique: false });
                    pinsStore.createIndex('synced', 'synced', { unique: false });
                }

                // Sync queue for pending operations
                if (!db.objectStoreNames.contains(this.SYNC_QUEUE_STORE)) {
                    const syncStore = db.createObjectStore(this.SYNC_QUEUE_STORE, { keyPath: 'id', autoIncrement: true });
                    syncStore.createIndex('timestamp', 'timestamp', { unique: false });
                    syncStore.createIndex('operation', 'operation', { unique: false });
                }

                // Meta store for sync state
                if (!db.objectStoreNames.contains(this.META_STORE)) {
                    db.createObjectStore(this.META_STORE, { keyPath: 'key' });
                }
            };
        });
    }

    /**
     * Generate unique ID
     */
    generateId() {
        return `pin_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    }

    /**
     * Add a new pin
     */
    async addPin(pinData) {
        const pin = {
            id: this.generateId(),
            ...pinData,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            synced: false
        };

        await this.put(this.PINS_STORE, pin);
        await this.addToSyncQueue('CREATE', pin);
        
        return pin;
    }

    /**
     * Update an existing pin
     */
    async updatePin(id, updates) {
        const pin = await this.get(this.PINS_STORE, id);
        if (!pin) throw new Error('Pin not found');

        const updatedPin = {
            ...pin,
            ...updates,
            updatedAt: new Date().toISOString(),
            synced: false
        };

        await this.put(this.PINS_STORE, updatedPin);
        await this.addToSyncQueue('UPDATE', updatedPin);
        
        return updatedPin;
    }

    /**
     * Delete a pin
     */
    async deletePin(id) {
        const pin = await this.get(this.PINS_STORE, id);
        if (!pin) return false;

        await this.delete(this.PINS_STORE, id);
        await this.addToSyncQueue('DELETE', { id, deletedAt: new Date().toISOString() });
        
        return true;
    }

    /**
     * Get all pins
     */
    async getAllPins() {
        return this.getAll(this.PINS_STORE);
    }

    /**
     * Get pins by category
     */
    async getPinsByCategory(category) {
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction([this.PINS_STORE], 'readonly');
            const store = transaction.objectStore(this.PINS_STORE);
            const index = store.index('category');
            const request = index.getAll(category);

            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }

    /**
     * Get unsynced pins
     */
    async getUnsyncedPins() {
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction([this.PINS_STORE], 'readonly');
            const store = transaction.objectStore(this.PINS_STORE);
            const index = store.index('synced');
            const request = index.getAll(false);

            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }

    /**
     * Mark pin as synced
     */
    async markPinSynced(id) {
        const pin = await this.get(this.PINS_STORE, id);
        if (pin) {
            pin.synced = true;
            await this.put(this.PINS_STORE, pin);
        }
    }

    /**
     * Add operation to sync queue
     */
    async addToSyncQueue(operation, data) {
        const queueItem = {
            operation,
            data,
            timestamp: new Date().toISOString(),
            retryCount: 0
        };
        await this.add(this.SYNC_QUEUE_STORE, queueItem);
    }

    /**
     * Get all pending sync operations
     */
    async getSyncQueue() {
        return this.getAll(this.SYNC_QUEUE_STORE);
    }

    /**
     * Clear sync queue item
     */
    async removeSyncQueueItem(id) {
        await this.delete(this.SYNC_QUEUE_STORE, id);
    }

    /**
     * Clear entire sync queue
     */
    async clearSyncQueue() {
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction([this.SYNC_QUEUE_STORE], 'readwrite');
            const store = transaction.objectStore(this.SYNC_QUEUE_STORE);
            const request = store.clear();

            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
        });
    }

    /**
     * Export all data as JSON (for backup/debug)
     */
    async exportData() {
        const pins = await this.getAllPins();
        const syncQueue = await this.getSyncQueue();
        
        return {
            exportedAt: new Date().toISOString(),
            pins,
            syncQueue
        };
    }

    /**
     * Import data from JSON
     */
    async importData(data) {
        if (data.pins && Array.isArray(data.pins)) {
            for (const pin of data.pins) {
                await this.put(this.PINS_STORE, pin);
            }
        }
    }

    // ==================== Generic IndexedDB Operations ====================

    /**
     * Generic get operation
     */
    async get(storeName, key) {
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction([storeName], 'readonly');
            const store = transaction.objectStore(storeName);
            const request = store.get(key);

            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }

    /**
     * Generic getAll operation
     */
    async getAll(storeName) {
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction([storeName], 'readonly');
            const store = transaction.objectStore(storeName);
            const request = store.getAll();

            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }

    /**
     * Generic put operation
     */
    async put(storeName, data) {
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction([storeName], 'readwrite');
            const store = transaction.objectStore(storeName);
            const request = store.put(data);

            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }

    /**
     * Generic add operation
     */
    async add(storeName, data) {
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction([storeName], 'readwrite');
            const store = transaction.objectStore(storeName);
            const request = store.add(data);

            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }

    /**
     * Generic delete operation
     */
    async delete(storeName, key) {
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction([storeName], 'readwrite');
            const store = transaction.objectStore(storeName);
            const request = store.delete(key);

            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
        });
    }

    /**
     * Get database stats
     */
    async getStats() {
        const pins = await this.getAllPins();
        const syncQueue = await this.getSyncQueue();
        const unsyncedPins = await this.getUnsyncedPins();

        return {
            totalPins: pins.length,
            unsyncedPins: unsyncedPins.length,
            pendingSyncOperations: syncQueue.length,
            categories: {
                water: pins.filter(p => p.category === 'water').length,
                power: pins.filter(p => p.category === 'power').length,
                medical: pins.filter(p => p.category === 'medical').length
            }
        };
    }
}

// Export for use in other modules
window.LocalDatabase = LocalDatabase;
