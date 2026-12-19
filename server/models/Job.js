const mongoose = require('mongoose');

const JobSchema = new mongoose.Schema({
  employerId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Employer',
    required: true
  },
  company: { type: String, required: true },
  companyInitial: { type: String },
  companyLogo: { type: String, default: '' },
  title: { type: String, required: true },
  location: { type: String, required: true },
  salary: { type: String, required: true },
  salaryNote: { type: String, default: '' },
  employerProvided: { type: Boolean, default: false },
  rating: { type: String },
  easyApply: { type: Boolean, default: true },
  status: {
    type: String,
    enum: ['Active', 'Closed'],
    default: 'Active'
  },
  statusColor: { type: String, default: 'bg-green-100 text-green-700' },
  applications: { type: Number, default: 0 },
  views: { type: Number, default: 0 },
  viewedBy: [{ type: String }],
  recruiterActions: { type: Number, default: 0 },
  shareLinks: [{
    linkId: { type: String, required: true },
    name: { type: String, required: true },
    createdAt: { type: Date, default: Date.now },
    clicks: { type: Number, default: 0 }
  }],
  qualifications: [{
    name: String,
    met: { type: Boolean, default: false }
  }],
  details: {
    workLocation: String,
    jobTitle: String,
    employmentType: String,
    experience: String,
    aboutRole: String,
    responsibilities: String,
    skillsRequired: String,
    salary: String,
    salaryType: String,
    currency: String,
    salaryMin: String,
    salaryMax: String,
    salaryNote: String,
    salaryAdditionalInfo: String,
    openings: String,
    qualification: String,
    stream: String,
    jobCategory: String,
    industry: String
  },
  screeningQuestions: [{
    question: String,
    type: { type: String, enum: ['Yes/No', 'Short Text', 'Number', 'Dropdown'] },
    maxLength: { type: Number, min: 1, max: 500 },
    maxDigits: { type: Number, min: 1, max: 100 },
    options: { type: [String], default: [] },
    required: { type: Boolean, default: true }
  }],
  // Per-Job SEO Overrides
  seo: {
    metaTitle: { type: String, default: '' },
    metaDescription: { type: String, default: '' },
    canonicalUrl: { type: String, default: '' },
    noindex: { type: Boolean, default: false },
    ogImage: { type: String, default: '' },
    slug: { type: String, default: '' }
  }
}, { timestamps: true });

JobSchema.index({ employerId: 1, createdAt: -1 });
JobSchema.index({ status: 1, createdAt: -1 });

// Automatically trigger live Google Sheet sync on Job create/update
JobSchema.post('save', function () {
  try {
    const { triggerLiveEmployerSync } = require('../services/googleSheetService');
    triggerLiveEmployerSync();
  } catch (err) {
    console.warn('[GoogleSheet] Job sync trigger error:', err.message);
  }
});

module.exports = mongoose.model('Job', JobSchema);
