const mongoose = require('mongoose');

const orderSchema = new mongoose.Schema(
  {
    marketId: {
      type: String,
      required: true,
      index: true,
    },
    side: {
      type: String,
      enum: ['BUY', 'SELL'],
      required: true,
    },
    price: {
      type: Number,
      required: true,
      min: 0,
      max: 1,
    },
    size: {
      type: Number,
      required: true,
      min: 0,
    },
    status: {
      type: String,
      enum: ['PENDING', 'OPEN', 'FILLED', 'CANCELLED', 'FAILED'],
      default: 'PENDING',
    },
    timestamp: {
      type: Date,
      default: Date.now,
    },
    // Response data from CLOB API after placement
    clobOrderId: String,
    outcome: String,
    transactionHash: String,
    errorMessage: String,
  },
  { timestamps: true }
);

module.exports = mongoose.model('Order', orderSchema);
