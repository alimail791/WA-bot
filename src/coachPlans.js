// Coaching Centre AI Team plans sold on raiseacademy.in/coach (Dec 2026).
// The page posts to /internal/coach-order (MAGNET_KEY); we create a normal payment order
// (product 'classcoach', meta.coach = true) and, once paid, alert the owner to set the centre up.
// Each payment covers 1 month; renewals are sent by hand for now.
export const COACH_PLANS = {
  desk: { title: 'Enquiry Desk · 1 month', amount: Number(process.env.COACH_DESK_PRICE || 1499) },
  team: { title: 'Coaching Centre AI Team (all 8 agents) · 1 month', amount: Number(process.env.COACH_TEAM_PRICE || 4999) },
};
export const coachPlan = (k) => COACH_PLANS[k] || null;
export const isCoachOrder = (order) => !!(order && order.meta && order.meta.coach);
