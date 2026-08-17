import StaffPayrollMonth from "../models/StaffPayrollMonth.js";
import { generatePayrollMonth } from "../services/payrollService.js";

export const generatePayroll = async (req, res) => {
    try {
        const { staffId, year, month } = req.body;

        const payroll = await generatePayrollMonth(staffId, year, month);

        res.json(payroll);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

export const addAdjustment = async (req, res) => {
    try {
        const { id } = req.params;

        const payroll = await StaffPayrollMonth.findById(id);

        payroll.adjustments.push(req.body);

        const adjustmentTotal = payroll.adjustments.reduce(
            (sum, a) => (a.type === "BONUS" ? sum + a.amount : sum - a.amount),
            0
        );

        payroll.adjustmentTotal = adjustmentTotal;
        payroll.netPayable = payroll.grossSalary + adjustmentTotal;

        await payroll.save();

        res.json(payroll);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

export const listPayroll = async (req, res) => {
    try {
        const { staffId, year, month } = req.query;

        const query = {};

        if (staffId) query.staffId = staffId;
        if (year) query.year = Number(year);
        if (month) query.month = Number(month);

        const payroll = await StaffPayrollMonth.find(query)
            .sort({ year: -1, month: -1 });

        res.json(payroll);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};
