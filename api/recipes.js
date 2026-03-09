// api/recipes.js
const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const Recipe = require('../models/Recipe');

let isConnected = false;

async function connectToDatabase() {
  // avoid reconnecting if mongoose is already connected
  if (mongoose.connection && mongoose.connection.readyState === 1) {
    isConnected = true;
    return;
  }

  if (!process.env.MONGO_URI) {
    throw new Error('MONGO_URI not set in .env');
  }

  await mongoose.connect(process.env.MONGO_URI, {
    useNewUrlParser: true,
    useUnifiedTopology: true
  });
  isConnected = true;
}

// GET /api/recipes
// supports: q (text search), ingredient, page, limit
router.get('/', async (req, res) => {
  try {
    await connectToDatabase();

    const { q, ingredient, page = 1, limit = 20 } = req.query;
    const filters = {};

    if (ingredient) {
      // match ingredient in the ingredients array (case-insensitive)
      filters.ingredients = { $regex: new RegExp(ingredient, 'i') };
    }

    let query = Recipe.find(filters);

    if (q) {
      // text search (requires the text index added in model)
      query = Recipe.find({ $text: { $search: q } });
    }

    // pagination
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const lim = Math.max(1, Math.min(100, parseInt(limit, 10) || 20));
    const skip = (pageNum - 1) * lim;

    const [items, total] = await Promise.all([
      query.sort({ createdAt: -1 }).skip(skip).limit(lim).lean(),
      Recipe.countDocuments(q ? { $text: { $search: q } } : filters)
    ]);

    res.json({
      page: pageNum,
      limit: lim,
      total,
      results: items
    });
  } catch (err) {
    console.error('GET /api/recipes error:', err);
    res.status(500).json({ message: 'Server error', error: err.message });
  }
});

// GET /api/recipes/:id  (supports Mongo _id or numeric legacy id)
router.get('/:id', async (req, res) => {
  try {
    await connectToDatabase();
    const { id } = req.params;

    let recipe = null;
    if (mongoose.Types.ObjectId.isValid(id)) {
      recipe = await Recipe.findById(id).lean();
    }
    if (!recipe) {
      // try numeric legacy id
      const num = Number(id);
      if (!Number.isNaN(num)) {
        recipe = await Recipe.findOne({ id: num }).lean();
      }
    }

    if (!recipe) return res.status(404).json({ message: 'Recipe not found' });
    res.json(recipe);
  } catch (err) {
    console.error('GET /api/recipes/:id error:', err);
    res.status(500).json({ message: 'Server error', error: err.message });
  }
});

// POST /api/recipes  create new recipe
router.post('/', async (req, res) => {
  try {
    await connectToDatabase();
    const payload = req.body;

    // minimal validation
    if (!payload.name || !payload.ingredients || !payload.instructions) {
      return res.status(400).json({ message: 'Missing required fields: name, ingredients, instructions' });
    }

    const recipe = new Recipe(payload);
    const saved = await recipe.save();
    res.status(201).json(saved);
  } catch (err) {
    console.error('POST /api/recipes error:', err);
    // duplicate id or validation errors
    if (err.name === 'MongoServerError' && err.code === 11000) {
      return res.status(409).json({ message: 'Duplicate key', error: err.message });
    }
    res.status(500).json({ message: 'Server error', error: err.message });
  }
});

// PUT /api/recipes/:id  update
router.put('/:id', async (req, res) => {
  try {
    await connectToDatabase();
    const { id } = req.params;
    const payload = req.body;

    const filter = mongoose.Types.ObjectId.isValid(id) ? { _id: id } : { id: Number(id) };
    const updated = await Recipe.findOneAndUpdate(filter, payload, { new: true, runValidators: true }).lean();

    if (!updated) return res.status(404).json({ message: 'Recipe not found' });
    res.json(updated);
  } catch (err) {
    console.error('PUT /api/recipes/:id error:', err);
    res.status(500).json({ message: 'Server error', error: err.message });
  }
});

// DELETE /api/recipes/:id
router.delete('/:id', async (req, res) => {
  try {
    await connectToDatabase();
    const { id } = req.params;
    const filter = mongoose.Types.ObjectId.isValid(id) ? { _id: id } : { id: Number(id) };

    const deleted = await Recipe.findOneAndDelete(filter).lean();
    if (!deleted) return res.status(404).json({ message: 'Recipe not found' });

    res.json({ message: 'Deleted', deleted });
  } catch (err) {
    console.error('DELETE /api/recipes/:id error:', err);
    res.status(500).json({ message: 'Server error', error: err.message });
  }
});

module.exports = router;
