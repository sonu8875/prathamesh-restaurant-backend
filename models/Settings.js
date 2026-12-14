import mongoose from 'mongoose';

const settingsSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      default: 'default',
      unique: true,
    },
    hotelName: {
      type: String,
      default: 'Saffron & Stone Hotel',
      trim: true,
    },
    upiId: {
      type: String,
      default: 'saffronstone@okicici',
      trim: true,
    },
    upiMerchantName: {
      type: String,
      default: 'Saffron & Stone Hotel',
      trim: true,
    },
    adminPinHash: {
      type: String,
      required: true,
    },
  },
  { timestamps: true }
);

export default mongoose.model('Settings', settingsSchema);
