const express = require('express');
const {
  initSession,
  checkSingle,
  refreshCaptcha,
  getCompanies,
  endSession,
} = require('../controllers/ipoController');

const router = express.Router();

/** Spec: GET /api/init — captcha + sessionId + companies (Puppeteer session). */
router.get('/init', initSession);

/** Spec: POST /api/refresh-captcha */
router.post('/refresh-captcha', refreshCaptcha);

/** Spec: POST /api/check-single — body: sessionId, companyShareId, boid, captcha */
router.post('/check-single', checkSingle);

/** Spec: GET /api/companies?sessionId= — cached list for dropdown */
router.get('/companies', getCompanies);

/** End browser session */
router.delete('/session', endSession);

module.exports = { ipoRouter: router };
