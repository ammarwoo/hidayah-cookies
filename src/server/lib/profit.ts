export interface ProfitInputs {
  moneyReceivedSen: number;
  ingredientCostSen: number;
  utilitiesCostSen: number;
  staffCostSen: number;
  deliveryCostSen: number;
}

export interface ProfitBreakdown {
  money_received_sen: number;
  ingredient_cost_sen: number;
  utilities_cost_sen: number;
  staff_cost_sen: number;
  delivery_cost_sen: number;
  total_expenses_sen: number;
  monthly_profit_sen: number;
}

/**
 * Monthly profit = money received - (ingredient cost + utilities + staff cost + real delivery cost)
 */
export function calculateMonthlyProfit(inputs: ProfitInputs): ProfitBreakdown {
  const totalExpensesSen =
    inputs.ingredientCostSen +
    inputs.utilitiesCostSen +
    inputs.staffCostSen +
    inputs.deliveryCostSen;

  return {
    money_received_sen: inputs.moneyReceivedSen,
    ingredient_cost_sen: inputs.ingredientCostSen,
    utilities_cost_sen: inputs.utilitiesCostSen,
    staff_cost_sen: inputs.staffCostSen,
    delivery_cost_sen: inputs.deliveryCostSen,
    total_expenses_sen: totalExpensesSen,
    monthly_profit_sen: inputs.moneyReceivedSen - totalExpensesSen,
  };
}
