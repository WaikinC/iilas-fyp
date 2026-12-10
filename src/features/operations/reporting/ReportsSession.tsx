import {createContext,useEffect,useMemo,type ReactNode} from 'react';
import type {StatisticsIdentity} from '../../../../lib/reportStatistics';
import type {createReportStatisticsClient,StatisticsClientState} from '../../../../lib/reportStatisticsClient';

export type ReportPeriod={dateFrom:string;dateTo:string};
export type ReportSession={
 client:ReturnType<typeof createReportStatisticsClient>;
 period:ReportPeriod;
 dirty:boolean;
 started:boolean;
 onChange:((state:StatisticsClientState)=>void)|null;
};
function createSlot(identityKey:string){
 let current:ReportSession|null=null;
 return {
  identityKey,
  read:()=>current,
  retain:(session:ReportSession)=>{current=session;},
  clear:()=>{current?.client.dispose();current=null;},
 };
}
type Slot=ReturnType<typeof createSlot>;
export const ReportsSessionContext=createContext<Slot|null>(null);

export function ReportsSessionProvider({identity,children}:{identity:StatisticsIdentity;children:ReactNode}){
 const {uid,workspaceId,role,version}=identity;
 const identityKey=JSON.stringify([uid,workspaceId,role,version]);
 const slot=useMemo(()=>createSlot(identityKey),[identityKey]);
 useEffect(()=>()=>slot.clear(),[slot]);
 return <ReportsSessionContext.Provider value={slot}>{children}</ReportsSessionContext.Provider>;
}
