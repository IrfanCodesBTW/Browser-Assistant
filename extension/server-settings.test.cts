const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function harness(stored, response = {ok: true, status: 200, body: '{"status":"ok"}'}) {
    let listener;
    const changes = [];
    const requests = [];
    const chrome = {
        alarms: {create() {}, onAlarm: {addListener() {}}},
        runtime: {id: 'ours', onInstalled: {addListener() {}}, onMessage: {addListener(fn) { listener = fn; }},
            getManifest: () => ({version: 'test'})},
        tabs: {query: async () => []},
        storage: {local: {
            async get() { return {...stored}; },
            async set(values) { Object.assign(stored, values); },
            onChanged: {addListener(fn) { changes.push(fn); }},
        }},
    };
    const ctx = vm.createContext({
        chrome, URL, importScripts() {}, console, AbortSignal: {timeout: () => ({})},
        setInterval: () => 0, clearInterval() {},
        fetch: async (url, options) => { requests.push({url, options}); return {...response, text: async () => response.body}; },
    });
    vm.runInContext(fs.readFileSync(`${__dirname}/background.js`, 'utf8'), ctx);
    const sender = {id: 'ours', url: 'https://example.test', tab: {id: 7, windowId: 3, url: 'https://example.test'}};
    const send = request => new Promise(resolve => listener(request, sender, resolve));
    return {send, requests, changes, stored};
}

test('api requests use the local server until a deployment is configured', async () => {
    const h = harness({});
    const result = await h.send({action: 'apiRequest', path: '/health', method: 'GET'});
    assert.equal(result.ok, true);
    assert.equal(h.requests.length, 1);
    assert.equal(h.requests[0].url, 'http://127.0.0.1:8000/health');
    assert.equal(h.requests[0].options.headers['X-Assistant-Token'], undefined);
});

test('a configured server URL and token are used for every request', async () => {
    const h = harness({assistantServerUrl: 'https://demo.onrender.com/', assistantApiToken: ' sekret '});
    await h.send({action: 'apiRequest', path: '/solve', method: 'POST', body: {text: 'x'}});
    assert.equal(h.requests[0].url, 'https://demo.onrender.com/solve');
    assert.equal(h.requests[0].options.method, 'POST');
    assert.equal(h.requests[0].options.headers['X-Assistant-Token'], 'sekret');
    assert.equal(h.requests[0].options.body, '{"text":"x"}');
});

test('an unsafe server URL cannot redirect requests away from the allowed schemes', async () => {
    for (const value of ['javascript:alert(1)', 'file:///etc/passwd', 'not a url', 42]) {
        const h = harness({assistantServerUrl: value});
        await h.send({action: 'apiRequest', path: '/health', method: 'GET'});
        assert.equal(h.requests[0].url, 'http://127.0.0.1:8000/health', String(value));
    }
});

test('each request reads the settings saved by the popup', async () => {
    const h = harness({assistantServerUrl: 'https://first.onrender.com'});
    await h.send({action: 'apiRequest', path: '/health', method: 'GET'});
    assert.equal(h.requests[0].url, 'https://first.onrender.com/health');
    h.stored.assistantServerUrl = 'https://second.onrender.com';
    h.stored.assistantApiToken = 'new-token';
    await h.send({action: 'apiRequest', path: '/health', method: 'GET'});
    assert.equal(h.requests[1].url, 'https://second.onrender.com/health');
    assert.equal(h.requests[1].options.headers['X-Assistant-Token'], 'new-token');
});
