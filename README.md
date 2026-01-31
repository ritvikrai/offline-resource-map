# Offline-First Resource Map

A progressive web application for mapping critical resources (water, power, medical) using OpenStreetMap. Works offline and syncs when connection returns.

## Features

- 🗺️ **OpenStreetMap Integration** - Full interactive map with zoom and pan
- 📍 **Pin Categories** - Water sources, Power stations, Medical facilities
- 📴 **Offline-First** - Works without internet connection
- 🔄 **Auto-Sync** - Automatically syncs data when connection returns
- 💾 **Local Storage** - Data stored in IndexedDB for persistence
- 📱 **PWA Support** - Install as a standalone app on mobile/desktop

## Quick Start

1. **Start the development server:**
   ```bash
   node server.js
   ```

2. **Open in browser:**
   ```
   http://localhost:3000
   ```

3. **Start mapping!**
   - Select a category (Water, Power, or Medical)
   - Click on the map to drop a pin
   - Click a pin to view details or delete it

## How It Works

### Local-First Architecture

The app uses a local-first architecture where all data is stored locally in IndexedDB before being synced to a server:

```
User Action → IndexedDB → Sync Queue → Server (when online)
```

### Data Flow

1. **Create Pin**: User clicks map → Pin stored in IndexedDB → Added to sync queue
2. **Offline Mode**: All operations work locally, queued for sync
3. **Back Online**: Sync manager processes queue and uploads changes
4. **Conflict Resolution**: Uses last-write-wins strategy

### Storage Structure

```javascript
// Pin object
{
    id: "pin_1234567890_abc123def",
    category: "water",        // water | power | medical
    latitude: 40.7128,
    longitude: -74.0060,
    notes: "Optional notes",
    createdAt: "2026-02-01T10:00:00Z",
    updatedAt: "2026-02-01T10:00:00Z",
    synced: false
}

// Sync Queue Item
{
    id: 1,
    operation: "CREATE",      // CREATE | UPDATE | DELETE
    data: { /* pin data */ },
    timestamp: "2026-02-01T10:00:00Z",
    retryCount: 0
}
```

## File Structure

```
offline-map/
├── index.html          # Main HTML page
├── manifest.json       # PWA manifest
├── sw.js              # Service worker for offline caching
├── server.js          # Development server
├── js/
│   ├── app.js         # Main application logic
│   ├── database.js    # IndexedDB wrapper
│   └── sync.js        # Sync manager
└── icons/             # PWA icons (create as needed)
```

## API Reference

### LocalDatabase

```javascript
const db = new LocalDatabase();
await db.init();

// Pin operations
await db.addPin({ category, latitude, longitude, notes });
await db.updatePin(id, { notes: 'Updated' });
await db.deletePin(id);
await db.getAllPins();
await db.getPinsByCategory('water');

// Export/Import
const data = await db.exportData();
await db.importData(data);
```

### SyncManager

```javascript
const sync = new SyncManager(database);

// Manual sync
await sync.forceSync();

// Listen for status changes
sync.onStatusChange((status) => {
    console.log(status.isOnline, status.isSyncing);
});
```

## Customization

### Adding New Categories

1. Add button in `index.html`:
   ```html
   <button class="category-btn shelter" data-category="shelter">
       <span class="icon">🏠</span>
       Shelter
   </button>
   ```

2. Add config in `app.js`:
   ```javascript
   this.categoryConfig = {
       // ... existing
       shelter: { color: '#9C27B0', emoji: '🏠', label: 'Shelter' }
   };
   ```

3. Add CSS for marker:
   ```css
   .marker-shelter { background: #9C27B0; }
   .category-btn.shelter .icon { background: #9C27B0; }
   ```

### Connecting to a Real Server

Update `sync.js` to use actual API endpoints:

```javascript
async syncOperation(item) {
    const response = await fetch('/api/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(item)
    });
    return response.ok;
}
```

## Browser Support

- Chrome 60+
- Firefox 55+
- Safari 11.1+
- Edge 79+

## License

MIT License - Use freely for any purpose.
