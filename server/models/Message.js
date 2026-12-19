const mongoose = require('mongoose');

const MessageSchema = new mongoose.Schema({
  applicationId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Application',
    required: true
  },
  employerId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Employer',
    required: true
  },
  employeeId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Employee',
    required: true
  },
  jobId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Job',
    required: false
  },
  senderModel: {
    type: String,
    required: true,
    enum: ['Employer', 'Employee']
  },
  content: {
    type: String,
    required: true
  },
  isRead: {
    type: Boolean,
    default: false
  }
}, { timestamps: true });

MessageSchema.index({ employerId: 1, createdAt: -1 });
MessageSchema.index({ employerId: 1, senderModel: 1, isRead: 1 });
MessageSchema.index({ employeeId: 1, senderModel: 1, isRead: 1 });
MessageSchema.index({ applicationId: 1, createdAt: 1 });

module.exports = mongoose.model('Message', MessageSchema);
