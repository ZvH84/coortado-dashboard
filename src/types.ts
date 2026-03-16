export interface WorkRecord {
  timestamp: string;
  userName: string;
  userCode: string;
  location: string;
  action: string;
  grossTime: string;
  netTime: string;
  totalBreaks: string;
  totalSiesta: string;
  details: string;
}

export interface AIAnalysis {
  summary: {
    totalNetTime: string;
    totalBreaks: string;
    totalSiesta: string;
    employeeCount: number;
  };
  insights: string[];
  recommendations: string[];
}
