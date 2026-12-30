// hide-watched.user.js
// ==UserScript==
// @name         Hide Watched
// @namespace    hide_watched
// @version      2.0.0
// @description  Mark YouTube videos as watched, hide them from feeds, with GM storage
// @match        *://www.youtube.com/*
// @run-at       document-start
// @grant        GM.getValue
// @grant        GM.setValue
// @grant        GM.deleteValue
// @grant        GM_xmlhttpRequest
// @connect      www.googleapis.com
// ==/UserScript==

(function () {
    'use strict';

    // Prevent two installed copies fighting over state.
    if (window.__HIDE_WATCHED_LOADED__) return;
    window.__HIDE_WATCHED_LOADED__ = true;

    // -------- Config --------
    const BUTTON_ID = 'hide-watched-button';
    const TOGGLE_ID = 'hide-watched-toggle';
    const STYLE_ID = 'hide-watched-style';
    const SETTINGS_KEY = 'hideWatchedSettings';
    const STORAGE_KEY = 'hideWatchedVideoIds';
    const MAX_STORAGE_ENTRIES = 200; // cap to avoid unbounded growth

    // -------- DOM helpers --------

    function yepLog(...args) {
        try { console.log('[HWP]', ...args); } catch (_) {}
    }

    function $(sel, root = document) {
        return (root.querySelector ? root.querySelector(sel) : null);
    }

    function $$(sel, root = document) {
        return (root.querySelectorAll ? [...root.querySelectorAll(sel)] : []);
    }

    // -------- Style injection --------

    function ensureStyles() {
        if ($('#' + STYLE_ID)) return;
        const style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = `
            /* Button */
            #${BUTTON_ID} {
                position: absolute;
                top: 20px;
                right: 20px;
                z-index: 9999;
                padding: 6px 12px;
                background: #fff;
                border: 1px solid #ccc;
                border-radius: 4px;
                font-size: 12px;
                cursor: pointer;
                color: #222;
                line-height: 1;
                white-space: nowrap;
            }
            #${BUTTON_ID}.active {
                background: #e8eaed;
                border-color: #909;
                color: #000;
            }
            /* Feed-hide toggle */
            #${TOGGLE_ID} {
                position: fixed;
                bottom: 20px;
                right: 20px;
                z-index: 9999;
                padding: 6px 10px;
                background: #fff;
                border: 1px solid #ccc;
                border-radius: 4px;
                font-size: 11px;
                cursor: pointer;
                color: #222;
            }
            #${TOGGLE_ID}.active {
                background: #ffe;
                border-color: #f55;
                color: #500;
            }
            /* Remove button from watched list */
            #${BUTTON_ID}.remove {
                border-color: #f55;
                color: #500;
            }
        `;
        (document.head || document.documentElement).appendChild(style);
    }

    // -------- GM storage helpers --------

    async function gmGet(key, fallback) {
        try {
            const getter = window.GM?.getValue || (typeof GM_getValue === 'function' ? GM_getValue : null);
            if (!getter) return fallback;
            const result = getter.call(window.GM || null, key, fallback);
            if (result && typeof result.then === 'function') {
                return result.then(v => v ?? fallback);
            }
            return result ?? fallback;
        } catch (_) { return fallback; }
    }

    async function gmSet(key, value) {
        try {
            const setter = window.GM?.setValue || (typeof GM_setValue === 'function' ? GM_setValue : null);
            if (!setter) return false;
            const result = setter.call(window.GM || null, key, value);
            if (result && typeof result.then === 'function') {
                return result.then(v => v ?? false);
            }
            return result ?? false;
        } catch (_) { return false; }
    }

    async function gmDelete(key) {
        try {
            const deleter = window.GM?.deleteValue || (typeof GM_deleteValue === 'function' ? GM_deleteValue : null);
            if (!deleter) return false;
            const result = deleter.call(window.GM || null, key);
            if (result && typeof result.then === 'function') {
                return result.then(v => v ?? false);
            }
            return result ?? false;
        } catch (_) { return false; }
    }

    // -------- Settings --------

    function defaultSettings() {
        return {
            hideFromFeeds: false,      // whether to hide watched videos from channel/home/feed pages
            lastCheck: Date.now()       // for TTL / culling
        };
    }

    async function loadSettings() {
        const stored = await gmGet(SETTINGS_KEY, JSON.stringify(defaultSettings()));
        try {
            const obj = JSON.parse(stored);
            // Merge with defaults so old installs get new fields
            return { ...defaultSettings(), ...obj };
        } catch (_) { return defaultSettings(); }
    }

    async function saveSettings(settings) {
        await gmSet(SETTINGS_KEY, JSON.stringify(settings));
    }

    // -------- Video ID extraction --------

    function getVideoId() {
        if (window.location.pathname !== '/watch') return '';
        return new URLSearchParams(window.location.search).get('v') || '';
    }

    function isWatchPage() {
        return window.location.pathname === '/watch' &&
            new URLSearchParams(window.location.search).has('v') &&
            Boolean(getVideoId());
    }

    // -------- Watched ID management --------

    let watchedIds = new Set();
    let settings = defaultSettings();

    async function loadWatchedIds() {
        const stored = await gmGet(STORAGE_KEY, '[]');
        try {
            const arr = JSON.parse(stored);
            if (Array.isArray(arr)) {
                // Cap size to avoid unbounded growth
                if (arr.length > MAX_STORAGE_ENTRIES) {
                    yepLog('Trimming watched list from', arr.length, 'to', MAX_STORAGE_ENTRIES);
                    arr.splice(MAX_STORAGE_ENTRIES);
                }
                watchedIds = new Set(arr);
            } else {
                watchedIds = new Set();
            }
        } catch (_) { watchedIds = new Set(); }

        // Sync settings
        settings = await loadSettings();
    }

    async function saveWatchedIds() {
        // Cap before saving
        if (watchedIds.size > MAX_STORAGE_ENTRIES) {
            const arr = [...watchedIds].slice(0, MAX_STORAGE_ENTRIES);
            watchedIds = new Set(arr);
        }
        await gmSet(STORAGE_KEY, JSON.stringify([...watchedIds]));
    }

    function isWatched(videoId) {
        return watchedIds.has(videoId);
    }

    function addWatched(videoId) {
        if (!videoId) return;
        watchedIds.add(videoId);
        // Enforce cap
        if (watchedIds.size > MAX_STORAGE_ENTRIES) {
            const arr = [...watchedIds].slice(0, MAX_STORAGE_ENTRIES);
            watchedIds = new Set(arr);
            yepLog('Watched list capped at', MAX_STORAGE_ENTRIES);
        }
        saveWatchedIds();
    }

    function removeWatched(videoId) {
        watchedIds.delete(videoId);
        saveWatchedIds();
    }

    // ------------- Feed-hide logic --------

    async function shouldHideFromFeeds() {
        return settings.hideFromFeeds;
    }

    // Check if a video element's ID should be hidden from feeds
    function shouldHideVideoElement(videoEl) {
        if (!shouldHideFromFeeds()) return false;
        const vid = getVideoIdFromElement(videoEl);
        return vid && isWatched(vid);
    }

    // Try to extract video ID from various element types
    function getVideoIdFromElement(el) {
        if (!el) return '';
        // From watch page video element
        if (el.id && el.id !== '') return el.id;
        // From href with ?v=
        try {
            const url = new URL(el.href || '', window.location.href);
            const v = url.searchParams.get('v');
            if (v) return v;
        } catch (_) {}
        // Common YouTube thumbnail/link patterns
        const str = el.textContent || el.getAttribute('data-video-id') || '';
        const m = str.match(/[?&]v=([^&]+)/);
        if (m) return m[1];
        return '';
    }

    // ------------- Title lock (like YT EP) --------

    let lockedVideoId = null;
    let lockedTitle = '';

    function tryLockTitle(videoId) {
        if (!isWatchPage() || isWatched(videoId)) return;
        // Remember the title the first time we see it for this video
        const titleEls = $$('h1.ytd-watch-metadata yt-formatted-string, #title h1');
        if (titleEls.length === 0) return;
        const titleEl = titleEls[0];
        if (lockedVideoId === videoId) return; // already locked
        lockedVideoId = videoId;
        lockedTitle = titleEl.textContent || '';
        yepLog('Title locked for:', videoId, '->', lockedTitle);
    }

    function applyLockedTitle() {
        if (!lockedTitle || !isWatchPage()) return;
        if (document.title !== lockedTitle) {
            document.title = lockedTitle;
        }
    }

    // ------------- Button creation --------

    function getButtonLabel() {
        const vid = getVideoId();
        if (!vid) return 'Mark';
        return isWatched(vid) ? 'Watched' : 'Watch';
    }

    function getButtonClass() {
        const vid = getVideoId();
        if (!vid) return '';
        return isWatched(vid) ? ' active' : '';
    }

    function updateButtonLabel() {
        const btn = $('#' + BUTTON_ID);
        if (btn) {
            btn.textContent = getButtonLabel();
            btn.className = 'hide-watched-button' + getButtonClass();
        }
    }

    function createButton() {
        try {
            const btn = document.createElement('button');
            if (!btn) return null;
            btn.id = BUTTON_ID;
            btn.className = 'hide-watched-button' + getButtonClass();
            const label = getButtonLabel() || 'Watch';
            btn.textContent = label;
            btn.title = isWatched(getVideoId()) ? 'Mark as unwatched' : 'Mark as watched';
            // Context menu for removal
            btn.addEventListener('contextmenu', (e) => {
                try { e.preventDefault(); } catch (_) {}
                const vid = getVideoId();
                if (vid) {
                    removeWatched(vid);
                    updateButtonLabel();
                    yepLog('Removed from watched list:', vid);
                }
            });
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const vid = getVideoId();
                if (!vid) return yepLog('Not on a watch page');
                if (isWatched(vid)) {
                    removeWatched(vid);
                } else {
                    addWatched(vid);
                }
                updateButtonLabel();
                // Re-apply after navigation
                if (isWatchPage()) tryLockTitle(vid);
            });
            return btn;
        } catch (_) { return null; }
    }

    // ------------- Smart button positioning --------

    function findPlayerContainer() {
        // Try to find .ytp-right-controls or similar
        const controls = $('#ytp-right-controls');
        if (controls && controls.style) return controls;
        // Try movie_player
        const player = $('#movie_player');
        if (player && player.style) return player;
        // Try the video itself
        const video = $('video');
        if (video && video.style) return video;
        return null;
    }

    function insertButtonSmart() {
        if ($('#' + BUTTON_ID)) return; // already present

        const body = document.body || document.documentElement;
        if (!body) return;

        const btn = createButton();
        if (!btn) { yepLog('insertButtonSmart: createButton returned falsy'); return; }

        // Ensure btn.style exists
        try { if (!btn.style) btn.style = {}; } catch (_) {}

        // Set fixed positioning safely
        try { btn.style.position = 'fixed'; } catch (_) {}
        try { btn.style.top = '20px'; } catch (_) {}
        try { btn.style.right = '20px'; } catch (_) {}
        try { btn.style.zIndex = '9999'; } catch (_) {}

        // Try smart container first
        const container = findPlayerContainer();
        if (container) {
            try { container.style.position = 'relative'; } catch (_) {}
            // Insert as first child
            try {
                const first = container.children[0];
                if (first) container.insertBefore(btn, first);
                else container.appendChild(btn);
                yepLog('Button inserted near player');
                return;
            } catch (_) {}
        }

        // Fallback: prepend to body
        try {
            const first = body.children[0];
            if (first) body.insertBefore(btn, first);
            else body.appendChild(btn);
        } catch (_) {}
        yepLog('Button inserted at fallback position (top-right)');
    }

    // ------------- Boot --------

    async function boot() {
        await loadWatchedIds();
        await loadSettings();
        ensureStyles();
        insertButtonSmart();
        // If we already have a video id, update UI
        const videoId = getVideoId();
        if (videoId) updateButtonLabel();
        // On watch page, try to lock title
        if (isWatchPage()) tryLockTitle(videoId);
    }

    // Run on document-start; fall back to load event
    if (document.readyState === 'complete') {
        boot();
    } else {
        window.addEventListener('load', boot, { once: true });
        boot();
    }

    // ------------- SPA navigation handling --------

    // Listen for YouTube navigation events
    function setupNavHandler() {
        if (!isWatchPage()) return;
        const debouncedInit = debounce(() => {
            // Re-apply watched state and title lock after navigation
            const vid = getVideoId();
            if (vid) {
                updateButtonLabel();
                tryLockTitle(vid);
            }
        }, 300);
        const onNavigate = (e) => {
            // yt-navigate-fire can fire multiple times; debounce
            debouncedInit();
        };
        window.addEventListener('yt-navigate-finish', onNavigate);
        window.addEventListener('yt-navigate-start', onNavigate);
        document.addEventListener('yt-navigate-finish', onNavigate);
        document.addEventListener('yt-navigate-start', onNavigate);
    }

    // Helper: simple debounce
    function debounce(func, wait) {
        let timeout = null;
        return function debounced(...args) {
            clearTimeout(timeout);
            timeout = setTimeout(() => func.apply(this, args), wait);
        };
    }

    // Initialize nav handler after first boot
    setTimeout(setupNavHandler, 500);

})();