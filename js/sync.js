/**
 * Sync Manager - Handles synchronization when connection returns
 * Implements a sync protocol for the local-first database
 */

class SyncManager {
    constructor(database, options = {}) {
        this.db = database;
        this.syncEndpoint = options.syncEndpoint || '/api/sync';
        this.isOnline = navigator.onLine;
        this.isSyncing = false;
        this.syncInterval = options.syncInterval || 30000; // 30 seconds
        this.maxRetries = options.maxRetries || 3;
        this.listeners = new Set();
        
        this.init();
    }

    /**
     * Initialize sync manager
     */
    init() {
        // Listen for online/offline events
        window.addEventListener('online', () => this.handleOnline());
        window.addEventListener('offline', () => this.handleOffline());

        // Start periodic sync check
        this.startPeriodicSync();

        // Initial status
        this.updateStatus();
    }

    /**
     * Handle coming online
     */
    async handleOnline() {
        console.log('🌐 Connection restored');
        this.isOnline = true;
        this.updateStatus();
        
        // Attempt to sync pending changes
        await this.sync();
    }

    /**
     * Handle going offline
     */
    handleOffline() {
        console.log('📴 Connection lost');
        this.isOnline = false;
        this.updateStatus();
    }

    /**
     * Register status change listener
     */
    onStatusChange(callback) {
        this.listeners.add(callback);
        return () => this.listeners.delete(callback);
    }

    /**
     * Update and notify status
     */
    updateStatus() {
        const status = {
            isOnline: this.isOnline,
            isSyncing: this.isSyncing
        };
        
        this.listeners.forEach(callback => callback(status));
    }

    /**
     * Start periodic sync
     */
    startPeriodicSync() {
        setInterval(async () => {
            if (this.isOnline && !this.isSyncing) {
                await this.sync();
            }
        }, this.syncInterval);
    }

    /**
     * Main sync function
     */
    async sync() {
        if (this.isSyncing || !this.isOnline) {
            return { success: false, reason: this.isSyncing ? 'already_syncing' : 'offline' };
        }

        this.isSyncing = true;
        this.updateStatus();

        try {
            console.log('🔄 Starting sync...');
            
            // Get pending operations from sync queue
            const syncQueue = await this.db.getSyncQueue();
            
            if (syncQueue.length === 0) {
                console.log('✅ No pending changes to sync');
                return { success: true, synced: 0 };
            }

            console.log(`📤 Syncing ${syncQueue.length} pending operations...`);

            // Process each operation
            const results = await this.processSyncQueue(syncQueue);
            
            // Get updated stats
            const stats = await this.db.getStats();
            
            console.log('✅ Sync complete:', results);
            
            return {
                success: true,
                synced: results.successful,
                failed: results.failed,
                stats
            };

        } catch (error) {
            console.error('❌ Sync failed:', error);
            return { success: false, error: error.message };
        } finally {
            this.isSyncing = false;
            this.updateStatus();
        }
    }

    /**
     * Process sync queue operations
     */
    async processSyncQueue(queue) {
        let successful = 0;
        let failed = 0;

        for (const item of queue) {
            try {
                const synced = await this.syncOperation(item);
                
                if (synced) {
                    // Remove from queue and mark pin as synced
                    await this.db.removeSyncQueueItem(item.id);
                    
                    if (item.operation !== 'DELETE' && item.data.id) {
                        await this.db.markPinSynced(item.data.id);
                    }
                    
                    successful++;
                } else {
                    failed++;
                }
            } catch (error) {
                console.error(`Failed to sync operation ${item.id}:`, error);
                failed++;
            }
        }

        return { successful, failed };
    }

    /**
     * Sync a single operation
     * In production, this would make actual API calls
     */
    async syncOperation(item) {
        // Simulate network request
        // In production, replace with actual API calls
        
        return new Promise((resolve) => {
            // Simulate network latency
            setTimeout(() => {
                // Simulate 95% success rate for demo
                const success = Math.random() > 0.05;
                
                if (success) {
                    console.log(`✓ Synced ${item.operation}: ${item.data.id || 'item'}`);
                } else {
                    console.log(`✗ Failed ${item.operation}: ${item.data.id || 'item'}`);
                }
                
                resolve(success);
            }, 100 + Math.random() * 200);
        });

        /* 
        // Production implementation would look like:
        const response = await fetch(this.syncEndpoint, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                operation: item.operation,
                data: item.data,
                timestamp: item.timestamp
            })
        });

        if (!response.ok) {
            throw new Error(`Sync failed: ${response.status}`);
        }

        return true;
        */
    }

    /**
     * Force sync (manual trigger)
     */
    async forceSync() {
        if (!this.isOnline) {
            return { success: false, reason: 'offline' };
        }
        
        return this.sync();
    }

    /**
     * Pull changes from server
     * For bi-directional sync
     */
    async pullChanges(lastSyncTime) {
        if (!this.isOnline) {
            return { success: false, reason: 'offline' };
        }

        /* 
        // Production implementation:
        const response = await fetch(`${this.syncEndpoint}?since=${lastSyncTime}`);
        const serverChanges = await response.json();
        
        // Merge server changes with local data
        for (const change of serverChanges) {
            await this.mergeChange(change);
        }
        
        return { success: true, pulled: serverChanges.length };
        */

        return { success: true, pulled: 0 };
    }

    /**
     * Merge a change from server
     * Implements last-write-wins conflict resolution
     */
    async mergeChange(serverChange) {
        const localPin = await this.db.get('pins', serverChange.id);
        
        if (!localPin) {
            // New pin from server
            await this.db.put('pins', { ...serverChange, synced: true });
            return 'created';
        }

        // Compare timestamps for conflict resolution
        const serverTime = new Date(serverChange.updatedAt).getTime();
        const localTime = new Date(localPin.updatedAt).getTime();

        if (serverTime > localTime) {
            // Server wins
            await this.db.put('pins', { ...serverChange, synced: true });
            return 'updated_from_server';
        } else if (localTime > serverTime && !localPin.synced) {
            // Local wins, need to push
            return 'local_newer';
        }

        return 'no_change';
    }

    /**
     * Get sync status
     */
    async getStatus() {
        const stats = await this.db.getStats();
        const queue = await this.db.getSyncQueue();

        return {
            isOnline: this.isOnline,
            isSyncing: this.isSyncing,
            pendingOperations: queue.length,
            unsyncedPins: stats.unsyncedPins,
            lastSync: localStorage.getItem('lastSyncTime') || null
        };
    }

    /**
     * Update last sync time
     */
    updateLastSyncTime() {
        localStorage.setItem('lastSyncTime', new Date().toISOString());
    }
}

// Export for use in other modules
window.SyncManager = SyncManager;
