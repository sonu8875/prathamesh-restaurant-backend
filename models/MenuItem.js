import mongoose from 'mongoose';

const menuItemSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    category: {
      type: String,
      enum: ['Starters', 'Main Course', 'Beverages', 'Desserts'],
      required: true,
    },
    description: {
      type: String,
      required: true,
      trim: true,
    },
    price: {
      type: Number,
      required: true,
      min: 0,
    },
    isVeg: {
      type: Boolean,
      default: true,
    },
    image: {
      type: String,
      default: '',
    },
    inStock: {
      type: Boolean,
      default: true,
    },
    prepTimeMins: {
      type: Number,
      default: 15,
    },
  },
  { timestamps: true }
);

export default mongoose.model('MenuItem', menuItemSchema);
