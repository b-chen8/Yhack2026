const mongoose = require('mongoose');

const marketSchema = new mongoose.Schema(
  {
    conditionId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    question: {
      type: String,
      required: true,
    },
    outcomes: {
      type: [String],
      default: [],
    },
    volume: {
      type: Number,
      default: 0,
    },
    liquidity: {
      type: Number,
      default: 0,
    },
    endDate: {
      type: Date,
    },
    active: {
      type: Boolean,
      default: true,
    },
    // Extra metadata cached from Gamma API
    slug: String,
    description: String,
    image: String,
    icon: String,
    category: String,
    tags: [String],
    outcomePrices: [String],
    // When this cache entry was last refreshed
    cachedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Market', marketSchema);
