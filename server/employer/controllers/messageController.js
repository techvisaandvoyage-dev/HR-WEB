const mongoose = require('mongoose');
const Message = require('../../models/Message');
const Employee = require('../../employee/models/Employee');
const Job = require('../../models/Job');
const Application = require('../../models/Application');
const { getIO } = require('../../socket');
const cacheService = require('../../services/cacheService');

// @desc    Get total unread message count for employer
// @route   GET /api/employer/messages/unread-count
// @access  Private
exports.getUnreadCount = async (req, res) => {
  try {
    const employerId = req.user.id;
    const count = await cacheService.getOrSet(
      `employer:unread:${employerId}`,
      async () => Message.countDocuments({
        employerId,
        senderModel: 'Employee',
        isRead: false
      }),
      { ttlSeconds: 120, l1TtlSeconds: 120 }
    );
    res.status(200).json({ success: true, count });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server Error' });
  }
};


// @desc    Get all conversations for the logged-in employer
// @route   GET /api/employer/messages/conversations
// @access  Private
exports.getConversations = async (req, res) => {
  try {
    const employerId = req.user.id;

    const conversations = await cacheService.getOrSet(
      `employer:convs:${employerId}`,
      async () => {
        const empObjId = mongoose.Types.ObjectId.isValid(employerId)
          ? new mongoose.Types.ObjectId(employerId)
          : employerId;

        const aggregated = await Message.aggregate([
          { $match: { employerId: empObjId, applicationId: { $ne: null } } },
          { $sort: { createdAt: -1 } },
          {
            $group: {
              _id: '$applicationId',
              lastMessage: { $first: '$content' },
              lastMessageTime: { $first: '$createdAt' },
              unreadCount: {
                $sum: {
                  $cond: [
                    {
                      $and: [
                        { $eq: ['$senderModel', 'Employee'] },
                        { $eq: ['$isRead', false] }
                      ]
                    },
                    1,
                    0
                  ]
                }
              }
            }
          },
          { $sort: { lastMessageTime: -1 } }
        ]);

        const conversationsMap = {};
        const appIds = [];
        for (const row of aggregated) {
          const appId = row._id.toString();
          appIds.push(row._id);
          conversationsMap[appId] = {
            applicationId: appId,
            lastMessage: row.lastMessage,
            lastMessageTime: row.lastMessageTime,
            unreadCount: row.unreadCount || 0
          };
        }

        if (appIds.length > 0) {
          const apps = await Application.find({ _id: { $in: appIds } }).select('_id isBlocked blockedBy blockedAt').lean();
          const appMap = {};
          apps.forEach(a => {
            appMap[a._id.toString()] = a;
          });
          appIds.forEach(rawId => {
            const id = rawId.toString();
            if (appMap[id]) {
              conversationsMap[id].isBlocked = appMap[id].isBlocked || false;
              conversationsMap[id].blockedBy = appMap[id].blockedBy || null;
              conversationsMap[id].blockedAt = appMap[id].blockedAt || null;
            }
          });
        }

        return Object.values(conversationsMap);
      },
      { ttlSeconds: 120, l1TtlSeconds: 120 }
    );

    res.status(200).json({
      success: true,
      data: conversations
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server Error' });
  }
};

// @desc    Get messages for a specific conversation
// @route   GET /api/employer/messages/applications/:applicationId
// @access  Private
exports.getMessages = async (req, res) => {
  try {
    const employerId = req.user.id;
    const applicationId = req.params.applicationId;
    const msgCacheKey = `employer:msgs:${employerId}:${applicationId}`;

    const cachedPayload = await cacheService.getOrSet(
      msgCacheKey,
      async () => {
        const application = await Application.findOne({ _id: applicationId, employerId }).lean();
        if (!application) return null;

        const messages = await Message.find({
          employerId,
          applicationId
        }).sort({ createdAt: 1 }).lean();

        return { application, messages };
      },
      { ttlSeconds: 120, l1TtlSeconds: 120 }
    );

    if (!cachedPayload) {
      return res.status(404).json({ success: false, message: 'Application not found' });
    }

    const { application, messages } = cachedPayload;
    const hasUnread = messages.some(m => m.senderModel === 'Employee' && !m.isRead);

    if (hasUnread) {
      const updateResult = await Message.updateMany(
        { employerId, applicationId, senderModel: 'Employee', isRead: false },
        { $set: { isRead: true } }
      );

      if (updateResult.modifiedCount > 0) {
        messages.forEach(m => {
          if (m.senderModel === 'Employee') m.isRead = true;
        });
        await cacheService.del(
          `employer:unread:${employerId}`,
          `employer:convs:${employerId}`,
          msgCacheKey,
          `employee:msgs:${application.employeeId}:${applicationId}`
        );
        const io = getIO();
        if (io) {
          io.to(`chat_${applicationId}`).emit('messages_marked_read', {
            applicationId,
            readBy: 'Employer'
          });
          io.emit('messages_marked_read', {
            applicationId,
            readBy: 'Employer',
            employerId,
            employeeId: application.employeeId
          });
        }
      }
    }

    res.status(200).json({
      success: true,
      data: messages,
      application: {
        isBlocked: application.isBlocked || false,
        blockedBy: application.blockedBy || null,
        blockedAt: application.blockedAt || null
      }
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server Error' });
  }
};

// @desc    Send a message
// @route   POST /api/employer/messages/applications/:applicationId
// @access  Private
exports.sendMessage = async (req, res) => {
  try {
    const employerId = req.user.id;
    const applicationId = req.params.applicationId;
    const { content } = req.body;

    if (!content) {
      return res.status(400).json({ success: false, message: 'Please provide message content' });
    }

    // Get the application to populate employeeId and jobId
    const application = await Application.findOne({ _id: applicationId, employerId });
    if (!application) {
      return res.status(404).json({ success: false, message: 'Application not found or unauthorized' });
    }

    if (application.isBlocked) {
      return res.status(403).json({
        success: false,
        message: application.blockedBy === 'Employer'
          ? 'You have blocked this candidate. Unblock to send messages.'
          : 'This conversation has been blocked by the candidate.'
      });
    }

    const newMessage = await Message.create({
      applicationId,
      employerId,
      employeeId: application.employeeId,
      jobId: application.jobId,
      senderModel: 'Employer',
      content
    });

    await cacheService.del(
      `employer:convs:${employerId}`,
      `employer:msgs:${employerId}:${applicationId}`,
      `employee:unread:${application.employeeId}`,
      `employee:convs:${application.employeeId}`,
      `employee:msgs:${application.employeeId}:${applicationId}`
    );

    // Broadcast via socket.io
    const io = getIO();
    if (io) {
      io.to(`chat_${applicationId}`).emit('receive_message', newMessage);
      io.emit('receive_message', newMessage);
      if (application.employeeId) {
        io.to(`user_${application.employeeId}`).emit('receive_message', newMessage);
      }
      io.emit('conversation_updated', {
        applicationId,
        lastMessage: newMessage.content,
        lastMessageTime: newMessage.createdAt,
        senderModel: 'Employer',
        employerId,
        employeeId: application.employeeId
      });
    }

    res.status(201).json({
      success: true,
      data: newMessage
    });
  } catch (error) {
    console.error("SEND_MESSAGE_ERROR:", error);
    res.status(500).json({ success: false, message: error.message, stack: error.stack });
  }
};

// @desc    Toggle block/unblock conversation by employer
// @route   POST /api/employer/messages/applications/:applicationId/toggle-block
// @access  Private
exports.toggleBlock = async (req, res) => {
  try {
    const employerId = req.user.id;
    const applicationId = req.params.applicationId;

    const application = await Application.findOne({ _id: applicationId, employerId });
    if (!application) {
      return res.status(404).json({ success: false, message: 'Application not found or unauthorized' });
    }

    if (application.isBlocked) {
      if (application.blockedBy !== 'Employer') {
        return res.status(403).json({
          success: false,
          message: 'Cannot unblock conversation blocked by the candidate.'
        });
      }
      application.isBlocked = false;
      application.blockedBy = null;
      application.blockedAt = null;
    } else {
      application.isBlocked = true;
      application.blockedBy = 'Employer';
      application.blockedAt = new Date();
    }

    await application.save();
    await cacheService.del(
      `employer:convs:${employerId}`,
      `employer:msgs:${employerId}:${applicationId}`,
      `employee:convs:${application.employeeId}`,
      `employee:msgs:${application.employeeId}:${applicationId}`
    );

    const io = getIO();
    if (io) {
      io.to(`chat_${applicationId}`).emit('conversation_block_toggled', {
        applicationId,
        isBlocked: application.isBlocked,
        blockedBy: application.blockedBy,
        blockedAt: application.blockedAt
      });
      io.emit('conversation_block_toggled', {
        applicationId,
        isBlocked: application.isBlocked,
        blockedBy: application.blockedBy,
        blockedAt: application.blockedAt
      });
    }

    res.status(200).json({
      success: true,
      data: {
        applicationId,
        isBlocked: application.isBlocked,
        blockedBy: application.blockedBy,
        blockedAt: application.blockedAt
      }
    });
  } catch (error) {
    console.error("TOGGLE_BLOCK_EMPLOYER_ERROR:", error);
    res.status(500).json({ success: false, message: 'Server Error' });
  }
};


// @desc    Initiate or get conversation for a candidate
// @route   POST /api/employer/messages/initiate/:employeeId
// @access  Private
exports.initiateConversation = async (req, res) => {
  try {
    const employerId = req.user.id;
    const employeeId = req.params.employeeId;

    const employee = await Employee.findById(employeeId);
    if (!employee) {
      return res.status(404).json({ success: false, message: 'Candidate not found' });
    }

    // Check if an application already exists between this employer and candidate
    let application = await Application.findOne({ employerId, employeeId })
      .populate('jobId', 'title location companyLogo')
      .sort({ createdAt: -1 });

    if (!application) {
      // Find an active job by this employer, or any job posted by this employer
      let job = await Job.findOne({ employerId, status: 'Active' });
      if (!job) {
        job = await Job.findOne({ employerId });
      }

      // If employer hasn't posted any jobs yet, create a default "Candidate Outreach" job
      if (!job) {
        job = await Job.create({
          employerId,
          title: 'Direct Candidate Outreach',
          location: 'Direct',
          jobType: ['Full Time'],
          description: 'Direct candidate conversation initiated by employer.',
          status: 'Active',
          views: 0,
          applicationCount: 0
        });
      }

      const seqCount = await Application.countDocuments();
      const newApp = await Application.create({
        jobId: job._id,
        employerId,
        employeeId,
        applicationNumber: 500101 + seqCount,
        status: 'Contacted',
        appliedDate: new Date(),
        timeline: [
          {
            status: 'Contacted',
            date: new Date(),
            note: 'Employer initiated conversation'
          }
        ]
      });

      application = await Application.findById(newApp._id).populate('jobId', 'title location companyLogo');
      await cacheService.del(
        `employer:convs:${employerId}`,
        `employer:apps:${employerId}`,
        `employer:candidates_dir:${employerId}`,
        `employee:convs:${employeeId}`,
        `employee:apps:${employeeId}`
      );
    }

    res.status(200).json({
      success: true,
      application
    });
  } catch (error) {
    console.error('Error in initiateConversation:', error);
    res.status(500).json({ success: false, message: 'Server Error' });
  }
};
