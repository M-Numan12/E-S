const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const dailyOrderController = require('../controllers/dailyOrderController');

router.get('/', auth, dailyOrderController.getDailyOrders);
router.post('/', auth, dailyOrderController.createDailyOrder);
router.put('/:id', auth, dailyOrderController.updateDailyOrder);
router.patch('/:id/status', auth, dailyOrderController.updateDailyOrderStatus);
router.delete('/:id', auth, dailyOrderController.deleteDailyOrder);

module.exports = router;
