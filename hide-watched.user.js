// hide-watched.user.js
// ==UserScript==
// @name         Hide Watched
// @namespace    hide_watched
// @version      1.0.0
// @description  Mark YouTube videos as watched and optionally hide them from feeds
// @match        *://www.youtube.com/*
// @run-at       document-start
// @grant        GM.getValue
// @grant        GM.setValue
// @grant        GM.deleteValue
// @connect      www.googleapis.com
// ==/UserScript==

(function () {
    'use strict';

    // Prevent two installed copies fighting over state.
    if (window.__HIDE_WATCHED_LOADED__) return;
    window.__HIDE_WATCHED_LOADED__ = true;

    const BUTTON_ID = 'hide-watched-button';
    const STYLE_ID = 'hide-watched-style';
    const STORAGE_KEY = 'hideWatchedVideoIds';
    const MAX_ATTEMPTS = 20;
    const RETRY_MS = 500;

    // ---------- DOM helpers ----------

    function yepLog(...args) {
        try { console.log('[HWP]', ...args); } catch (_) {}
    }

    function $(sel, root = document) {
        return (root.querySelector ? root.querySelector(sel) : null);
    }

    function $$(sel, root = document) {
        return (root.querySelectorAll ? [...root.querySelectorAll(sel)] : []);
    }

    // ---------- Speed-like button styling ----------

    function ensureStyles() {
        if ($('#' + STYLE_ID)) return;
        const style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = `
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
            }
            #${BUTTON_ID}.active {
                background: #e8eaed;
                border-color: #909;
                color: #000;
            }
        `;
        (document.head || document.documentElement).appendChild(style);
    }

    // ---------- GM storage ----------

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

    // ---------- Video ID extraction ----------

    function getVideoId() {
        if (window.location.pathname !== '/watch') return '';
        return new URLSearchParams(window.location.search).get('v') || '';
    }

    function isWatchPage() {
        return window.location.pathname === '/watch' &&
            new URLSearchParams(window.location.search).has('v') &&
            Boolean(getVideoId());
    }

    // ---------- Main button + logic ----------

    let watchedIds = new Set();

    async function loadWatchedIds() {
        const stored = await gmGet(STORAGE_KEY, '[]');
        try {
            const arr = JSON.parse(stored);
            if (Array.isArray(arr)) watchedIds = new Set(arr);
            else watchedIds = new Set();
        } catch (_) { watchedIds = new Set(); }
    }

    async function saveWatchedIds() {
        await gmSet(STORAGE_KEY, JSON.stringify([...watchedIds]));
    }

    function toggleWatched(videoId) {
        if (watchedIds.has(videoId)) {
            watchedIds.delete(videoId);
            yepLog('Removed from watched set:', videoId);
        } else {
            watchedIds.add(videoId);
            yepLog('Added to watched set:', videoId);
        }
        saveWatchedIds();
        updateButtonLabel();
    }

    function getButtonLabel() {
        return watchedIds.has(getVideoId()) ? 'Watched' : 'Watch';
    }

    function updateButtonLabel() {
        const btn = $('#' + BUTTON_ID);
        if (btn) btn.textContent = getButtonLabel();
    }

    function createButton() {
        try {
            const btn = document.createElement('button');
            // Debug: check btn type
            if (!btn) { yepLog('createButton: btn is falsy'); return null; }
            btn.id = BUTTON_ID;
            // Debug: check if we can set properties
            try { btn.style = {}; } catch (_) { yepLog('createButton: cannot set style'); }
            const label = getButtonLabel() || 'Watch';
            btn.textContent = label;
            try { btn.title = watchedIds.has(getVideoId()) ? 'Mark as unwatched' : 'Mark as watched'; } catch (_) {}
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const videoId = getVideoId();
                if (!videoId) return yepLog('Not on a watch page');
                toggleWatched(videoId);
                // Re-apply after navigation
                if (isWatchPage()) tryLockTitle(videoId);
            });
            return btn;
        } catch (_) { yepLog('createButton: exception'); return null; }
    }

    // ---------- Position button near player ----------

    function insertButton() {
        if ($('#' + BUTTON_ID)) return;

        // Simple insertion: try body, fallback to fixed position
        const body = document.body || document.documentElement;
        if (!body) return;

        // Check if button already exists somewhere else
        if ($('#' + BUTTON_ID)) return;

        // Prepend to body with fixed positioning
        const btn = createButton();
        if (!btn) { yepLog('insertButton: createButton returned falsy'); return; }
        btn.style.position = 'fixed';
        btn.style.top = '20px';
        btn.style.right = '20px';
        btn.style.zIndex = '9999';
        // Use insertBefore to prepend (El has insertBefore but not prepend)
        const first = body.children[0];
        if (first) body.insertBefore(btn, first); else body.appendChild(btn);
    }

    // ---------- Title lock (like YT EP) ----------

    let lockedVideoId = null;
    let lockedTitle = '';

    function tryLockTitle(videoId) {
        if (!isWatchPage() || watchedIds.has(videoId)) return;
        // Simple lock: remember the title the first time we see it
        const titleEl = $$('h1.ytd-watch-metadata yt-formatted-string, #title h1')?.[0];
        if (!titleEl) return;
        if (lockedVideoId === videoId) return;
        lockedVideoId = videoId;
        lockedTitle = titleEl.textContent || '';
        yepLog('Title locked for:', videoId, '->', lockedTitle);
    }

    // ---------- Boot ----------

    async function boot() {
        await loadWatchedIds();
        ensureStyles();
        insertButton();
        // If we already have a video id, update UI
        const videoId = getVideoId();
        if (videoId) updateButtonLabel();
    }

    // Run on document-start; fall back to load event
    if (document.readyState === 'complete') {
        boot();
    } else {
        window.addEventListener('load', boot, { once: true });
        boot();
    }
})();