import {createContext} from 'react';

export type VerificationSource = {
 kind: 'inventory' | 'delivery';
 record: {id:string;name?:unknown;productName?:unknown;reference?:unknown;type?:unknown};
};

export const VerificationNavigation = createContext<{
 source: VerificationSource | null;
 open: (source: VerificationSource) => void;
 clear: () => void;
} | null>(null);
