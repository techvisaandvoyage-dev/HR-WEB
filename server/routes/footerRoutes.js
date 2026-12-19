const express = require('express');
const router = express.Router();
const FooterConfig = require('../models/FooterConfig');
const cacheService = require('../services/cacheService');

// GET footer configuration
router.get('/', async (req, res) => {
  try {
    const config = await cacheService.getOrSet(
      'footer:config',
      async () => {
        let doc = await FooterConfig.findOne().lean();
        if (!doc) {
          const created = await FooterConfig.create({});
          doc = created.toObject ? created.toObject() : created;
        }
        return doc;
      },
      { ttlSeconds: 300, l1TtlSeconds: 300 }
    );
    res.json(config);
  } catch (error) {
    console.error('Error fetching footer config:', error);
    res.status(500).json({ message: 'Server Error' });
  }
});

// PUT update footer configuration
router.put('/', async (req, res) => {
  try {
    const updateData = { ...req.body };
    delete updateData._id;
    delete updateData.__v;

    const updated = await FooterConfig.findOneAndUpdate(
      {},
      { $set: updateData },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );
    await cacheService.del('footer:config', 'homepage:config');
    res.json(updated);
  } catch (error) {
    console.error('Error updating footer config:', error);
    res.status(400).json({ message: error.message });
  }
});

module.exports = router;
