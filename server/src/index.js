require('dotenv').config();
const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');

const marketsRouter = require('./routes/markets');
const ordersRouter = require('./routes/orders');
const activityRouter = require('./routes/activity');
const analyticsRouter = require('./routes/analytics');
const hedgeRouter = require('./routes/hedge');

const app = express();
const PORT = process.env.PORT || 5000;
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/polymarket';

// Middleware
app.use(cors());
app.use(express.json());

// Routes
app.use('/api/markets', marketsRouter);
app.use('/api/orders', ordersRouter);
app.use('/api/activity', activityRouter);
app.use('/api/analytics', analyticsRouter);
app.use('/api/hedge', hedgeRouter);

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(err.status || 500).json({
    error: err.message || 'Internal Server Error',
  });
});

// Connect to MongoDB, then start server
mongoose
  .connect(MONGODB_URI)
  .then(() => {
    console.log('Connected to MongoDB');
    app.listen(PORT, () => {
      console.log(`Server running on http://localhost:${PORT}`);
    });
  })
  .catch((err) => {
    console.error('MongoDB connection error:', err.message);
    console.warn('Starting server without MongoDB — cached routes will be unavailable.');
    app.listen(PORT, () => {
      console.log(`Server running on http://localhost:${PORT}`);
    });
  });
