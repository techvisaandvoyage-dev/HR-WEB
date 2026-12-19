const express = require('express');
const router = express.Router();
const Page = require('../models/Page');
const cacheService = require('../services/cacheService');
const { invalidateSeoCache } = require('../services/seoService');

// GET all pages
router.get('/', async (req, res) => {
  try {
    const statusKey = req.query.status ? String(req.query.status).trim() : 'all';
    const pages = await cacheService.getOrSet(
      `pages:list:${statusKey}`,
      async () => {
        const filter = {};
        if (req.query.status) filter.status = req.query.status;
        return Page.find(filter).sort({ createdAt: -1 }).lean();
      },
      { ttlSeconds: 300, l1TtlSeconds: 300 }
    );
    res.json(pages);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server Error' });
  }
});

// GET single page by slug
router.get('/:slug', async (req, res) => {
  try {
    const slugParam = String(req.params.slug || '');
    const page = await cacheService.getOrSet(
      `pages:slug:${slugParam}`,
      async () => {
        // try finding by slug first, or id if it matches ObjectId format
        let found = await Page.findOne({ slug: slugParam }).lean();
        if (!found && slugParam.match(/^[0-9a-fA-F]{24}$/)) {
          found = await Page.findById(slugParam).lean();
        }
        return found || null;
      },
      { ttlSeconds: 300, l1TtlSeconds: 300 }
    );

    if (!page) {
      return res.status(404).json({ message: 'Page not found' });
    }
    res.json(page);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server Error' });
  }
});

// POST create new page
router.post('/', async (req, res) => {
  try {
    const page = new Page(req.body);
    const savedPage = await page.save();
    await Promise.all([cacheService.delByPrefix('pages:'), invalidateSeoCache()]);
    res.status(201).json(savedPage);
  } catch (error) {
    console.error(error);
    res.status(400).json({ message: error.message });
  }
});

// PUT update page
router.put('/:id', async (req, res) => {
  try {
    const updatedPage = await Page.findByIdAndUpdate(req.params.id, req.body, { new: true });
    if (!updatedPage) {
      return res.status(404).json({ message: 'Page not found' });
    }
    await Promise.all([cacheService.delByPrefix('pages:'), invalidateSeoCache()]);
    res.json(updatedPage);
  } catch (error) {
    console.error(error);
    res.status(400).json({ message: error.message });
  }
});

// POST rename footer column across all pages
router.post('/rename-column', async (req, res) => {
  try {
    const { oldColumnName, newColumnName } = req.body;
    if (!oldColumnName || !newColumnName) {
      return res.status(400).json({ message: 'Both oldColumnName and newColumnName are required' });
    }
    const result = await Page.updateMany({ footer: oldColumnName }, { footer: newColumnName });
    await cacheService.delByPrefix('pages:');
    res.json({ success: true, modifiedCount: result.modifiedCount });
  } catch (error) {
    console.error('Error renaming column:', error);
    res.status(500).json({ message: error.message });
  }
});

// DELETE page
router.delete('/:id', async (req, res) => {
  try {
    const deletedPage = await Page.findByIdAndDelete(req.params.id);
    if (!deletedPage) {
      return res.status(404).json({ message: 'Page not found' });
    }
    await Promise.all([cacheService.delByPrefix('pages:'), invalidateSeoCache()]);
    res.json({ message: 'Page deleted' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: error.message });
  }
});

module.exports = router;
