export type EmployeeSchedule = {
  id: string;
  employee: string;
  days: string[];
  startTime: string;
  endTime: string;
  notes: string;
  active: boolean;
};

export const WEEKDAYS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];

export const DEFAULT_BUSINESS_HOURS = { open: "08:00", close: "19:00", days: WEEKDAYS.slice(0, 6) };
