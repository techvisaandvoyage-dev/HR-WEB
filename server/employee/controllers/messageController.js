const Message = require('../../models/Message');
const Application = require('../../models/Application');
const { getIO } = require('../../socket');
const cacheService = require('../../services/cacheService');

// @desc    Get total unread message count for employee
// @route   GET /api/employee/messages/unread-count
// @access  Private
exports.getUnreadCount = async (req, res) => {
  try {
    const employeeId = req.employee.id;
    const count = await cacheService.getOrSet(
      `employee:unread:${employeeId}`,
      async () => Message.countDocuments({
        employeeId,
        senderModel: 'Employer',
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

// @desc    Get all conversations for the logged-in employee
// @route   GET /api/employee/messages/conversations
// @access  Private
exports.getConversations = async (req, res) => {
  try {
    const employeeId = req.employee.id;

    const conversations = await cacheService.getOrSet(
      `employee:convs:${employeeId}`,
      async () => {
        // 1. Get all applications for this employee
        const applications = await Application.find({ employeeId })
          .populate('employerId', 'companyName')
          .populate('jobId', 'title location jobType salary companyLogo details')
          .sort({ appliedDate: -1 })
          .lean();

        if (applications.length === 0) return [];

        const appIds = applications.map(a => a._id);
        const allMessages = await Message.find({ applicationId: { $in: appIds } })
          .sort({ createdAt: -1 })
          .lean();

        const msgsByApp = new Map();
        for (const m of allMessages) {
          const key = String(m.applicationId);
          if (!msgsByApp.has(key)) msgsByApp.set(key, []);
          msgsByApp.get(key).push(m);
        }

        const list = [];
        for (const app of applications) {
          const messages = msgsByApp.get(String(app._id)) || [];
          // Only include conversations where the employer has initiated the chat
          if (messages.length === 0) continue;

          const lastMessage = messages[0].content;
          const lastMessageTime = messages[0].createdAt;
          const unreadCount = messages.filter(m => m.senderModel === 'Employer' && !m.isRead).length;

          list.push({
            applicationId: app._id,
            jobId: app.jobId?._id || null,
            companyName: app.employerId?.companyName || 'Unknown Company',
            jobTitle: app.jobId?.title || 'Unknown Job',
            location: app.jobId?.location || '',
            jobType: app.jobId?.jobType || [],
            salary: app.jobId?.salary || '',
            companyLogo: app.jobId?.companyLogo || '',
            jobDetails: app.jobId?.details || {},
            isBlocked: app.isBlocked || false,
            blockedBy: app.blockedBy || null,
            blockedAt: app.blockedAt || null,
            lastMessage,
            lastMessageTime,
            unreadCount
          });
        }

        list.sort((a, b) => new Date(b.lastMessageTime) - new Date(a.lastMessageTime));
        return list;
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
// @route   GET /api/employee/messages/applications/:applicationId
// @access  Private
exports.getMessages = async (req, res) => {
  try {
    const employeeId = req.employee.id;
    const applicationId = req.params.applicationId;
    const msgCacheKey = `employee:msgs:${employeeId}:${applicationId}`;

    const cachedPayload = await cacheService.getOrSet(
      msgCacheKey,
      async () => {
        const application = await Application.findOne({ _id: applicationId, employeeId })
          .populate('jobId', 'title location jobType salary companyLogo details description requirements')
          .populate('employerId', 'companyName companyLogo')
          .lean();
        if (!application) return null;

        const messages = await Message.find({
          employeeId,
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
    const hasUnread = messages.some(m => m.senderModel === 'Employer' && !m.isRead);

    if (hasUnread) {
      const updateResult = await Message.updateMany(
        { employeeId, applicationId, senderModel: 'Employer', isRead: false },
        { $set: { isRead: true } }
      );

      if (updateResult.modifiedCount > 0) {
        messages.forEach(m => {
          if (m.senderModel === 'Employer') m.isRead = true;
        });
        await Promise.all([
          cacheService.del(
            `employee:unread:${employeeId}`,
            `employee:convs:${employeeId}`,
            msgCacheKey,
            `employer:msgs:${application.employerId?._id || application.employerId}:${applicationId}`
          ),
        ]);
        const io = getIO();
        if (io) {
          io.to(`chat_${applicationId}`).emit('messages_marked_read', {
            applicationId,
            readBy: 'Employee'
          });
          io.emit('messages_marked_read', {
            applicationId,
            readBy: 'Employee',
            employeeId,
            employerId: application.employerId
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
        blockedAt: application.blockedAt || null,
        job: application.jobId || null,
        employer: application.employerId || null
      }
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server Error' });
  }
};

// @desc    Send a message
// @route   POST /api/employee/messages/applications/:applicationId
// @access  Private
exports.sendMessage = async (req, res) => {
  try {
    const employeeId = req.employee.id;
    const applicationId = req.params.applicationId;
    const { content } = req.body;

    if (!content) {
      return res.status(400).json({ success: false, message: 'Please provide message content' });
    }

    // Get the application to verify and get employerId and jobId
    const application = await Application.findOne({ _id: applicationId, employeeId });
    if (!application) {
      return res.status(404).json({ success: false, message: 'Application not found or unauthorized' });
    }

    if (application.isBlocked) {
      return res.status(403).json({
        success: false,
        message: application.blockedBy === 'Employee' 
          ? 'You have blocked this conversation. Unblock it to send messages.' 
          : 'This conversation has been blocked by the employer.'
      });
    }

    const newMessage = await Message.create({
      applicationId,
      employerId: application.employerId,
      employeeId,
      jobId: application.jobId,
      senderModel: 'Employee',
      content
    });

    await cacheService.del(
      `employee:convs:${employeeId}`,
      `employee:msgs:${employeeId}:${applicationId}`,
      `employer:unread:${application.employerId}`,
      `employer:convs:${application.employerId}`,
      `employer:msgs:${application.employerId}:${applicationId}`
    );

    // Broadcast via socket.io
    const io = getIO();
    if (io) {
      io.to(`chat_${applicationId}`).emit('receive_message', newMessage);
      io.emit('receive_message', newMessage);
      if (application.employerId) {
        io.to(`user_${application.employerId}`).emit('receive_message', newMessage);
      }
      io.emit('conversation_updated', {
        applicationId,
        lastMessage: newMessage.content,
        lastMessageTime: newMessage.createdAt,
        senderModel: 'Employee',
        employerId: application.employerId,
        employeeId
      });
    }

    res.status(201).json({
      success: true,
      data: newMessage
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server Error' });
  }
};

// @desc    Toggle block/unblock conversation by employee
// @route   POST /api/employee/messages/applications/:applicationId/toggle-block
// @access  Private
exports.toggleBlock = async (req, res) => {
  try {
    const employeeId = req.employee.id;
    const applicationId = req.params.applicationId;

    const application = await Application.findOne({ _id: applicationId, employeeId });
    if (!application) {
      return res.status(404).json({ success: false, message: 'Application not found or unauthorized' });
    }

    if (application.isBlocked) {
      if (application.blockedBy !== 'Employee') {
        return res.status(403).json({
          success: false,
          message: 'Cannot unblock conversation blocked by the employer.'
        });
      }
      application.isBlocked = false;
      application.blockedBy = null;
      application.blockedAt = null;
    } else {
      application.isBlocked = true;
      application.blockedBy = 'Employee';
      application.blockedAt = new Date();
    }

    await application.save();
    await cacheService.del(
      `employee:convs:${employeeId}`,
      `employee:msgs:${employeeId}:${applicationId}`,
      `employer:convs:${application.employerId}`,
      `employer:msgs:${application.employerId}:${applicationId}`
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
    console.error("TOGGLE_BLOCK_EMPLOYEE_ERROR:", error);
    res.status(500).json({ success: false, message: 'Server Error' });
  }
};

