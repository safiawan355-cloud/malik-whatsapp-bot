import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import youtubedl from 'youtube-dl-exec';
import fs from 'fs';
import path from 'path';

dotenv.config();
const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3000;
const API_KEY = process.env.API_KEY || '';

function requireKey(req, res, next){
  if (API_KEY){
    const key = req.headers['x-api-key'] || req.query.apikey;
    if (!key || key !== API_KEY) return res.status(401).json({ error: 'Missing or invalid API key' });
  }
  next();
}

app.get('/', (req, res) => {
  res.json({ name: 'Malik API', status: 'ok' });
});

// YT MP4
app.get('/api/ytmp4', requireKey, async (req, res) => {
  try {
    const url = req.query.url;
    if (!url) return res.status(400).json({ error: 'url query required' });
    const info = await youtubedl(url, { dumpSingleJson: true, noWarnings: true, noCheckCertificate: true, preferFreeFormats: true, youtubeSkipDashManifest: true });
    const formats = info.formats || [];
    let pick = formats.filter(f => f.ext === 'mp4' && f.filesize).sort((a,b)=> (b.filesize||0)-(a.filesize||0))[0];
    if (!pick) pick = formats.slice(-1)[0];
    const download = pick?.url || null;
    res.json({ title: info.title, download, info });
  } catch (e){
    console.error(e);
    res.status(500).json({ error: 'Failed to fetch video info', raw: String(e) });
  }
});

// YT MP3
app.get('/api/ytmp3', requireKey, async (req, res) => {
  try {
    const url = req.query.url || req.query.q;
    if (!url) return res.status(400).json({ error: 'url or q query required' });
    const info = await youtubedl(url, { dumpSingleJson: true, noWarnings: true, noCheckCertificate: true, preferFreeFormats: true, youtubeSkipDashManifest: true });
    const formats = info.formats || [];
    let pick = formats.filter(f => f.acodec && f.acodec !== 'none').sort((a,b)=> (b.filesize||0)-(a.filesize||0))[0];
    if (!pick) pick = formats.find(f=>f.ext==='m4a') || formats.slice(-1)[0];
    const download = pick?.url || null;
    res.json({ title: info.title, download, info });
  } catch (e){
    console.error(e);
    res.status(500).json({ error: 'Failed to fetch audio info', raw: String(e) });
  }
});

// TikTok
app.get('/api/tiktok', requireKey, async (req, res) => {
  try {
    const url = req.query.url;
    if (!url) return res.status(400).json({ error: 'url required' });
    const info = await youtubedl(url, { dumpSingleJson: true, noWarnings: true });
    const formats = info.formats || [];
    const pick = formats.find(f=>f.vcodec && f.acodec) || formats[0];
    res.json({ title: info.title || info.creator, download: pick?.url || null, info });
  } catch (e){
    console.error(e);
    res.status(500).json({ error: 'Failed to fetch tiktok info', raw: String(e) });
  }
});

// Instagram
app.get('/api/instagram', requireKey, async (req, res) => {
  try {
    const url = req.query.url;
    if (!url) return res.status(400).json({ error: 'url required' });
    const info = await youtubedl(url, { dumpSingleJson: true, noWarnings: true });
    const formats = info.formats || [];
    const pick = formats[0];
    res.json({ title: info.title || info.id, download: pick?.url || null, info });
  } catch (e){
    console.error(e);
    res.status(500).json({ error: 'Failed to fetch instagram info', raw: String(e) });
  }
});

// Facebook
app.get('/api/facebook', requireKey, async (req, res) => {
  try {
    const url = req.query.url;
    if (!url) return res.status(400).json({ error: 'url required' });
    const info = await youtubedl(url, { dumpSingleJson: true, noWarnings: true });
    const formats = info.formats || [];
    const pick = formats.find(f=>f.ext==='mp4') || formats[0];
    res.json({ title: info.title || info.id, download: pick?.url || null, info });
  } catch (e){
    console.error(e);
    res.status(500).json({ error: 'Failed to fetch facebook info', raw: String(e) });
  }
});

// Generic info
app.get('/api/info', requireKey, async (req, res) => {
  try {
    const url = req.query.url || req.query.q;
    if (!url) return res.status(400).json({ error: 'url or q required' });
    const info = await youtubedl(url, { dumpSingleJson: true, noWarnings: true });
    res.json({ info });
  } catch (e){
    console.error(e);
    res.status(500).json({ error: 'Failed to fetch info', raw: String(e) });
  }
});

app.listen(PORT, ()=> console.log(`Malik API running on port ${PORT}`));
