import React, { useState, useEffect, useMemo, useRef } from 'react';
import { GoogleGenAI, Modality } from "@google/genai";
import { 
  Download, 
  Brain, 
  Clock, 
  Coffee, 
  Sun, 
  Users, 
  ChevronDown, 
  ChevronUp, 
  AlertCircle,
  RefreshCw,
  LayoutDashboard,
  Table as TableIcon,
  Lightbulb,
  FileText,
  Calendar,
  User as UserIcon,
  Zap,
  BarChart3,
  ArrowRight,
  Cpu,
  Mic,
  MicOff,
  Volume2,
  Sparkles
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { WorkRecord, AIAnalysis } from './types';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbysbk5YMcxMqceG_HKd3JZKoz-m_4lBzDBKlba94j6suYisu4PQSOsT70cFpJ-oG8sF/exec';

export default function App() {
  const [data, setData] = useState<WorkRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [isVoiceActive, setIsVoiceActive] = useState(false);
  const [isVoiceConnecting, setIsVoiceConnecting] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [showUI, setShowUI] = useState(true);
  const [lastScrollY, setLastScrollY] = useState(0);

  const audioContextRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sessionRef = useRef<any>(null);
  const audioQueueRef = useRef<string[]>([]);
  const isPlayingRef = useRef(false);

  useEffect(() => {
    const handleScroll = () => {
      const currentScrollY = window.scrollY;
      if (currentScrollY > lastScrollY && currentScrollY > 100) {
        setShowUI(false);
      } else {
        setShowUI(true);
      }
      setLastScrollY(currentScrollY);
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [lastScrollY]);

  const startAudioCapture = async () => {
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('A böngésző nem támogatja a hangrögzítést.');
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      
      const audioContext = new AudioContext({ sampleRate: 16000 });
      await audioContext.resume();
      audioContextRef.current = audioContext;
      
      const source = audioContext.createMediaStreamSource(stream);
      const processor = audioContext.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;

      processor.onaudioprocess = (e) => {
        const inputData = e.inputBuffer.getChannelData(0);
        const pcmData = new Int16Array(inputData.length);
        for (let i = 0; i < inputData.length; i++) {
          pcmData[i] = Math.max(-1, Math.min(1, inputData[i])) * 0x7FFF;
        }
        const base64Data = btoa(String.fromCharCode(...new Uint8Array(pcmData.buffer)));
        
        if (sessionRef.current) {
          sessionRef.current.sendRealtimeInput({
            media: { data: base64Data, mimeType: 'audio/pcm;rate=16000' }
          });
        }
      };

      source.connect(processor);
      processor.connect(audioContext.destination);
    } catch (err) {
      console.error("Error capturing audio:", err);
      setVoiceError('Mikrofon hozzáférés megtagadva vagy hiba történt.');
      stopVoiceAssistant();
    }
  };

  const playAudio = async (base64Data: string) => {
    audioQueueRef.current.push(base64Data);
    if (!isPlayingRef.current) {
      processAudioQueue();
    }
  };

  const processAudioQueue = async () => {
    if (audioQueueRef.current.length === 0) {
      isPlayingRef.current = false;
      return;
    }

    isPlayingRef.current = true;
    const base64Data = audioQueueRef.current.shift()!;
    
    try {
      if (!audioContextRef.current) {
        audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
      }
      const audioContext = audioContextRef.current;
      
      if (audioContext.state === 'suspended') {
        await audioContext.resume();
      }

      const binaryString = atob(base64Data);
      const bytes = new Uint8Array(binaryString.length);
      for (let i = 0; i < binaryString.length; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }
      
      const intData = new Int16Array(bytes.buffer);
      const floatData = new Float32Array(intData.length);
      for (let i = 0; i < intData.length; i++) {
        floatData[i] = intData[i] / 32768.0;
      }

      const buffer = audioContext.createBuffer(1, floatData.length, 24000);
      buffer.getChannelData(0).set(floatData);
      
      const source = audioContext.createBufferSource();
      source.buffer = buffer;
      
      // Use a gain node to prevent clipping and smooth transitions
      const gainNode = audioContext.createGain();
      gainNode.gain.setValueAtTime(1, audioContext.currentTime);
      
      source.connect(gainNode);
      gainNode.connect(audioContext.destination);
      
      source.onended = () => {
        source.disconnect();
        gainNode.disconnect();
        processAudioQueue();
      };
      source.start(0);
    } catch (err) {
      console.error("Error playing audio:", err);
      processAudioQueue();
    }
  };

  const startVoiceAssistant = async () => {
    setIsVoiceConnecting(true);
    setVoiceError(null);
    try {
      if (!process.env.GEMINI_API_KEY) {
        throw new Error('Hiányzó API kulcs. Kérlek ellenőrizd a beállításokat.');
      }

      const stats = calculateLocalStats(filteredData);
      const dataSummary = `
        Current Filters:
        - Selected Employee: ${selectedUser}
        - Date Range: ${startDate || 'N/A'} to ${endDate || 'N/A'}
        
        Stats for current view:
        - Total Net Time: ${stats.totalNetTime}
        - Total Breaks: ${stats.totalBreaks}
        - Total Siesta: ${stats.totalSiesta}
        - Employee Count in view: ${stats.employeeCount}
        
        User Breakdown (Top/Selected):
        ${JSON.stringify(stats.userBreakdown.slice(0, 20))}
        
        Sample Records (First 5 and Last 10 of current view):
        ${JSON.stringify([...filteredData.slice(0, 5), ...filteredData.slice(-10)])}
      `;

      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });
      const session = await ai.live.connect({
        model: "gemini-2.5-flash-native-audio-preview-09-2025",
        config: {
          responseModalities: [Modality.AUDIO],
          systemInstruction: `You are Cortado AI, a professional workforce analytics assistant. 
          You have access to the following workforce data summary (which respects the user's current filters): ${dataSummary}.
          
          Guidelines:
          1. Use the provided "Stats for current view" as the primary source of truth for totals.
          2. If the user asks about a specific person or date, check if it matches the "Current Filters".
          3. Analyze the "Recent Records" to give specific examples if asked.
          4. Be concise, professional, and helpful. 
          5. Always respond in Hungarian.`,
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: "Kore" } }
          }
        },
        callbacks: {
          onopen: () => {
            setIsVoiceConnecting(false);
            setIsVoiceActive(true);
            startAudioCapture();
          },
          onmessage: async (message) => {
            if (message.serverContent?.modelTurn?.parts[0]?.inlineData?.data) {
              playAudio(message.serverContent.modelTurn.parts[0].inlineData.data);
            }
          },
          onclose: () => stopVoiceAssistant(),
          onerror: (err) => {
            console.error("Live API Error:", err);
            stopVoiceAssistant();
          }
        }
      });
      sessionRef.current = session;
    } catch (err) {
      console.error("Failed to connect to Live API:", err);
      setVoiceError(err instanceof Error ? err.message : 'Ismeretlen hiba a csatlakozáskor');
      setIsVoiceConnecting(false);
    }
  };

  const stopVoiceAssistant = () => {
    setIsVoiceActive(false);
    setIsVoiceConnecting(false);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current = null;
    }
    if (audioContextRef.current) {
      audioContextRef.current.close();
      audioContextRef.current = null;
    }
    if (sessionRef.current) {
      sessionRef.current.close();
      sessionRef.current = null;
    }
    audioQueueRef.current = [];
    isPlayingRef.current = false;
  };
  const [analysis, setAnalysis] = useState<AIAnalysis | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showRawData, setShowRawData] = useState(false);

  // Filter states for PDF
  const [selectedUser, setSelectedUser] = useState<string>('Összesített');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');

  const [currentPage, setCurrentPage] = useState<'dashboard' | 'performance' | 'reports' | 'ai'>('dashboard');

  const fetchData = async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(SCRIPT_URL);
      if (!response.ok) throw new Error('Hiba az adatok letöltésekor');
      const rawData: string[][] = await response.json();
      
      if (rawData.length > 1) {
        const records: WorkRecord[] = rawData.slice(1).map(row => ({
          timestamp: row[0] || '',
          userName: row[1] || '',
          userCode: row[2] || '',
          location: row[3] || '',
          action: row[4] || '',
          grossTime: row[5] || '',
          netTime: row[6] || '',
          totalBreaks: row[7] || '',
          totalSiesta: row[8] || '',
          details: row[9] || '',
        }));
        
        setData(records);
        localStorage.setItem('work_data_cache', JSON.stringify(records));
        
        const stats = calculateLocalStats(records);
        analyzeData(records, stats);
      } else {
        setData([]);
      }
    } catch (err) {
      setError('Nem sikerült csatlakozni a táblázathoz. Próbáld újra pár pillanat múlva.');
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const parseTimeToMinutes = (str: string): number => {
    if (!str) return 0;
    const s = str.trim();
    // Handle "Xó Yp" format
    const match = s.match(/(\d+)ó\s*(\d+)p/);
    if (match) {
      return parseInt(match[1], 10) * 60 + parseInt(match[2], 10);
    }
    // Handle "HH:mm" format
    const colonMatch = s.match(/(\d+):(\d+)/);
    if (colonMatch) {
      return parseInt(colonMatch[1], 10) * 60 + parseInt(colonMatch[2], 10);
    }
    // Handle decimal format
    const decimal = parseFloat(s.replace(',', '.'));
    if (!isNaN(decimal)) {
      return Math.round(decimal * 60);
    }
    return 0;
  };

  const formatMinutesToTime = (totalMinutes: number): string => {
    const hours = Math.floor(totalMinutes / 60);
    const minutes = Math.round(totalMinutes % 60);
    return `${hours}ó ${minutes}p`;
  };

  const calculateLocalStats = (records: WorkRecord[]) => {
    let netMins = 0, breakMins = 0, siestaMins = 0;
    const userStats: Record<string, { net: number, breaks: number }> = {};
    
    records.forEach(r => {
      const net = parseTimeToMinutes(r.netTime);
      const brk = parseTimeToMinutes(r.totalBreaks);
      const sie = parseTimeToMinutes(r.totalSiesta);
      
      netMins += net;
      breakMins += brk;
      siestaMins += sie;
      
      if (!userStats[r.userName]) {
        userStats[r.userName] = { net: 0, breaks: 0 };
      }
      userStats[r.userName].net += net;
      userStats[r.userName].breaks += brk;
    });

    const topEmployees = Object.entries(userStats)
      .map(([name, s]) => ({
        name,
        netTime: formatMinutesToTime(s.net),
        breaks: formatMinutesToTime(s.breaks)
      }))
      .sort((a, b) => b.name.localeCompare(a.name));

    return {
      totalNetTime: formatMinutesToTime(netMins),
      totalBreaks: formatMinutesToTime(breakMins),
      totalSiesta: formatMinutesToTime(siestaMins),
      employeeCount: Object.keys(userStats).length,
      userBreakdown: topEmployees
    };
  };

  const analyzeData = async (records: WorkRecord[], stats: any) => {
    if (records.length === 0) return;
    setAnalyzing(true);
    try {
      if (!process.env.GEMINI_API_KEY) {
        throw new Error('Missing Gemini API Key');
      }
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      const model = "gemini-3-flash-preview";
      const prompt = `
        Munkaidő elemzés. 
        Aggregált adatok: ${JSON.stringify(stats)}
        Nyers adatok mintája (utolsó 20 bejegyzés): ${JSON.stringify(records.slice(-20))}
        Feladat: Fogalmazz meg 3-5 szakmai megfigyelést (insights) és 2-3 javaslatot a hatékonyság növelésére.
        A válasz nyelve: Magyar.
        A válasz SZIGORÚAN CSAK EGY ÉRVÉNYES JSON LEGYEN, semmi más szöveg!
        JSON formátum: {"insights": ["..."], "recommendations": ["..."]}
      `;

      const result = await ai.models.generateContent({
        model,
        contents: [{ parts: [{ text: prompt }] }],
        config: { responseMimeType: "application/json" }
      });

      const text = result.text;
      if (!text) throw new Error('Empty AI response');
      
      const aiResult = JSON.parse(text);
      setAnalysis({
        summary: stats,
        insights: aiResult.insights || [],
        recommendations: aiResult.recommendations || []
      });
    } catch (err) {
      console.error('AI Analysis error:', err);
      setAnalysis({
        summary: stats,
        insights: ["Az MI elemzés jelenleg nem érhető el. Kérjük, ellenőrizze az internetkapcsolatot vagy próbálja újra később."],
        recommendations: ["Ellenőrizd a kapcsolatot és az API beállításokat."]
      });
    } finally {
      setAnalyzing(false);
    }
  };

  useEffect(() => {
    const cached = localStorage.getItem('work_data_cache');
    if (cached) {
      const records = JSON.parse(cached);
      setData(records);
      const stats = calculateLocalStats(records);
      setAnalysis({ summary: stats, insights: [], recommendations: [] });
    }
    fetchData();
  }, []);

  useEffect(() => {
    setError(null);
    setPdfUrl(null);
  }, [selectedUser, startDate, endDate]);

  const uniqueUsers = useMemo(() => {
    return Array.from(new Set(data.map(r => r.userName.trim()))).filter(Boolean).sort();
  }, [data]);

  const userStats = useMemo(() => {
    const stats: Record<string, { net: number, breaks: number }> = {};
    data.forEach(r => {
      const name = r.userName.trim();
      if (!name) return;
      if (!stats[name]) stats[name] = { net: 0, breaks: 0 };
      stats[name].net += parseTimeToMinutes(r.netTime);
      stats[name].breaks += parseTimeToMinutes(r.totalBreaks);
    });
    return Object.entries(stats).map(([name, s]) => ({
      name,
      net: s.net,
      breaks: s.breaks,
      total: s.net + s.breaks
    })).sort((a, b) => b.net - a.net);
  }, [data]);

  const normalizeDate = (dateStr: string) => {
    if (!dateStr) return '';
    const parts = dateStr.split(/[.\s-]+/).filter(Boolean);
    if (parts.length < 3) return '';
    const y = parts[0];
    const m = parts[1].padStart(2, '0');
    const d = parts[2].padStart(2, '0');
    return `${y}-${m}-${d}`;
  };

  const filteredData = useMemo(() => {
    return data.filter(r => {
      const trimmedName = r.userName.trim();
      const matchesUser = !selectedUser || selectedUser === 'Összesített' || trimmedName === selectedUser.trim();
      
      const recordDate = normalizeDate(r.timestamp);
      const matchesStart = !startDate || recordDate >= startDate;
      const matchesEnd = !endDate || recordDate <= endDate;
      
      return matchesUser && matchesStart && matchesEnd;
    });
  }, [data, selectedUser, startDate, endDate]);

  const groupedData = useMemo(() => {
    if (selectedUser !== 'Összesített') {
      // Single user: Group by Day
      const groups: Record<string, WorkRecord[]> = {};
      filteredData.forEach(r => {
        const date = r.timestamp.split(' ')[0];
        if (!groups[date]) groups[date] = [];
        groups[date].push(r);
      });
      return Object.entries(groups).sort((a, b) => b[0].localeCompare(a[0])).map(([label, records]) => ({
        label,
        records: records.sort((a, b) => a.timestamp.localeCompare(b.timestamp)),
        type: 'day' as const
      }));
    } else {
      // Aggregated: Group by Person
      const groups: Record<string, WorkRecord[]> = {};
      filteredData.forEach(r => {
        const user = r.userName;
        if (!groups[user]) groups[user] = [];
        groups[user].push(r);
      });
      return Object.entries(groups).sort((a, b) => a[0].localeCompare(b[0])).map(([label, records]) => ({
        label,
        records: records.sort((a, b) => a.timestamp.localeCompare(b.timestamp)),
        type: 'person' as const
      }));
    }
  }, [filteredData, selectedUser]);

  const [generatingPDF, setGeneratingPDF] = useState(false);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);

  const generatePDF = async () => {
    setGeneratingPDF(true);
    setError(null);
    setPdfUrl(null);
    try {
      if (!selectedUser) {
        setError('Kérlek válassz dolgozót!');
        setGeneratingPDF(false);
        return;
      }

      const doc = new jsPDF();

      if (filteredData.length === 0) {
        setError('Nincs adat a megadott feltételekkel!');
        setGeneratingPDF(false);
        return;
      }

      doc.setFillColor(15, 15, 18);
      doc.rect(0, 0, 210, 40, 'F');
      doc.setFontSize(22);
      doc.setTextColor(255, 255, 255);
      doc.text('Munkaidő Riport', 14, 22);
      
      doc.setFontSize(10);
      doc.setTextColor(150, 150, 150);
      doc.text('coortado AI', 175, 22);

      doc.setFontSize(10);
      doc.setTextColor(200, 200, 200);
      doc.text(`Típus: ${selectedUser === 'Összesített' ? 'Összesített' : 'Egyéni'}`, 14, 32);
      doc.text(`Dolgozó: ${selectedUser}`, 70, 32);
      doc.text(`Időszak: ${startDate || 'Kezdet'} - ${endDate || 'Ma'}`, 14, 37);
      doc.text(`Generálva: ${new Date().toLocaleString('hu-HU')}`, 130, 37);

      // Calculate totals per person for the summary (in minutes)
      const personTotals: Record<string, { net: number, br: number, si: number }> = {};
      filteredData.forEach(r => {
        const name = r.userName.trim();
        if (!personTotals[name]) personTotals[name] = { net: 0, br: 0, si: 0 };
        personTotals[name].net += parseTimeToMinutes(r.netTime);
        personTotals[name].br += parseTimeToMinutes(r.totalBreaks);
        personTotals[name].si += parseTimeToMinutes(r.totalSiesta);
      });

      const totalNetMins = Object.values(personTotals).reduce((sum, p) => sum + p.net, 0);
      const totalBrMins = Object.values(personTotals).reduce((sum, p) => sum + p.br, 0);
      const totalSiMins = Object.values(personTotals).reduce((sum, p) => sum + p.si, 0);

      let currentY = 60;

      // Use groupedData for PDF structure
      groupedData.forEach((group) => {
        if (currentY > 250) {
          doc.addPage();
          currentY = 20;
        }

        doc.setFontSize(14);
        doc.setTextColor(0);
        doc.setFont('helvetica', 'bold');
        doc.text(`${group.type === 'day' ? 'Dátum' : 'Dolgozó'}: ${group.label}`, 14, currentY);
        doc.setFont('helvetica', 'normal');
        currentY += 5;

        let groupRunningNetMins = 0;

        const tableRows = group.records.map(r => {
          const nMins = parseTimeToMinutes(r.netTime);
          groupRunningNetMins += nMins;
          
          // Extract time from timestamp if possible
          const timePart = r.timestamp.split(/\s+/).slice(1).join(' ') || r.timestamp;
          
          return [
            timePart,
            r.userName,
            r.action,
            r.netTime,
            formatMinutesToTime(groupRunningNetMins),
            r.details || ''
          ];
        });

        autoTable(doc, {
          startY: currentY,
          head: [['Idő', 'Név', 'Művelet', 'Nettó', 'Össz.', 'Megjegyzés']],
          body: tableRows,
          theme: 'grid',
          headStyles: { fillColor: [40, 40, 40], textColor: [255, 255, 255], fontStyle: 'bold' },
          styles: { fontSize: 8, overflow: 'linebreak', cellPadding: 2 },
          columnStyles: {
            0: { cellWidth: 20 },
            1: { cellWidth: 30 },
            2: { cellWidth: 30 },
            3: { cellWidth: 15 },
            4: { cellWidth: 15 },
            5: { cellWidth: 'auto' }
          },
          margin: { left: 14, right: 14 },
          didDrawPage: (data) => {
            currentY = data.cursor?.y || currentY;
          }
        });
        
        currentY = (doc as any).lastAutoTable.finalY + 15;
      });

      if (currentY > 200) {
        doc.addPage();
        currentY = 20;
      }

      doc.setDrawColor(200);
      doc.line(14, currentY, 196, currentY);
      currentY += 10;
      
      doc.setFontSize(14);
      doc.setTextColor(40);
      doc.setFont('helvetica', 'bold');
      doc.text('ÖSSZESÍTETT STATISZTIKA', 14, currentY);
      currentY += 10;
      
      if (selectedUser === 'Összesített') {
        const summaryRows = Object.entries(personTotals).map(([name, totals]) => [
          name,
          formatMinutesToTime(totals.net),
          formatMinutesToTime(totals.br),
          formatMinutesToTime(totals.si)
        ]);

        autoTable(doc, {
          startY: currentY,
          head: [['Dolgozó', 'Nettó', 'Szünet', 'Szieszta']],
          body: summaryRows,
          theme: 'striped',
          headStyles: { fillColor: [60, 60, 60] },
          styles: { fontSize: 10 }
        });
      } else {
        doc.setFontSize(11);
        doc.setFont('helvetica', 'normal');
        doc.text(`Dolgozó: ${selectedUser}`, 14, currentY);
        doc.text(`Összes Nettó Munkaidő: ${formatMinutesToTime(totalNetMins)}`, 14, currentY + 7);
        doc.text(`Összes Szünet: ${formatMinutesToTime(totalBrMins)}`, 14, currentY + 14);
        doc.text(`Összes Szieszta: ${formatMinutesToTime(totalSiMins)}`, 14, currentY + 21);
      }

      const fileName = `riport_${selectedUser.replace(/\s+/g, '_')}_${new Date().toISOString().split('T')[0]}.pdf`;
      
      const pdfBlob = doc.output('blob');
      const url = URL.createObjectURL(pdfBlob);
      setPdfUrl(url);

      // Standard save attempt - try sharing first on mobile, otherwise save
      let shared = false;
      if (navigator.share && navigator.canShare && navigator.canShare({ files: [new File([pdfBlob], fileName, { type: 'application/pdf' })] })) {
        const file = new File([pdfBlob], fileName, { type: 'application/pdf' });
        try {
          await navigator.share({
            files: [file],
            title: 'Munkaidő Riport',
            text: `${selectedUser} munkaidő riportja`
          });
          shared = true;
        } catch (shareErr) {
          console.log('Share failed or cancelled:', shareErr);
        }
      }

      if (!shared) {
        try {
          doc.save(fileName);
        } catch (saveErr) {
          console.warn('doc.save failed, using fallback', saveErr);
          const link = document.createElement('a');
          link.href = url;
          link.download = fileName;
          link.style.display = 'none';
          document.body.appendChild(link);
          link.click();
          setTimeout(() => {
            document.body.removeChild(link);
          }, 100);
        }
      }

    } catch (err) {
      console.error('PDF generation error:', err);
      setError('Hiba történt a PDF generálása közben. Kérlek próbáld újra.');
    } finally {
      setGeneratingPDF(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-[#0F0F12] text-white font-sans selection:bg-emerald-500/30 overflow-y-auto overflow-x-hidden">
      {/* Background Blobs for Glassmorphism */}
      <div className="fixed inset-0 z-0 overflow-hidden pointer-events-none">
        <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] bg-emerald-500/10 rounded-full blur-[120px] animate-float" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[50%] h-[50%] bg-blue-500/10 rounded-full blur-[150px] animate-float" style={{ animationDelay: '-5s' }} />
        <div className="absolute top-[20%] right-[10%] w-[30%] h-[30%] bg-purple-500/5 rounded-full blur-[100px] animate-float" style={{ animationDelay: '-2s' }} />
      </div>

      <header className={cn(
        "fixed top-6 left-1/2 -translate-x-1/2 z-[100] glass-dark border border-white/10 rounded-[2rem] px-6 h-14 flex items-center justify-center shadow-2xl w-auto min-w-[300px] transition-all duration-500 hover:scale-[1.02] active:scale-[0.98]",
        showUI ? "translate-y-0 opacity-100" : "-translate-y-32 opacity-0"
      )} style={{ perspective: '1000px', transformStyle: 'preserve-3d' }}>
        <motion.div 
          className="flex items-center gap-6"
          initial={{ rotateX: 0 }}
          animate={{ rotateX: [0, 2, 0, -2, 0] }}
          transition={{ duration: 6, repeat: Infinity, ease: "easeInOut" }}
        >
          <div className="flex items-center gap-3">
            <h1 className="text-lg font-display font-normal tracking-tighter leading-none text-white/90">
              c<span className="text-blue-400">oo</span>rtado <span className="font-black">AI</span>
            </h1>
            <div className="h-4 w-[1px] bg-white/10" />
            <p className="text-[8px] font-mono text-white/40 uppercase tracking-[0.4em] font-bold">dashboard</p>
          </div>
          
          <div className="h-4 w-[1px] bg-white/10 hidden sm:block" />
          
          <div className="hidden sm:flex items-center gap-2">
            <p className="text-[10px] font-bold leading-none text-white/70">Zoltán Sz.</p>
            <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
          </div>
        </motion.div>
      </header>

      <main className="relative z-10 max-w-7xl mx-auto px-6 pt-32 pb-32 space-y-12">
        {error && (
          <motion.div initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }} className="p-5 glass border-red-500/20 rounded-[2rem] flex items-center gap-4 text-red-400 shadow-2xl">
            <AlertCircle className="w-6 h-6 flex-shrink-0" />
            <p className="text-sm font-bold">{error}</p>
          </motion.div>
        )}

        <AnimatePresence mode="wait">
          {currentPage === 'dashboard' && (
            <motion.div 
              key="dashboard"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="flex flex-col items-center justify-center min-h-[60vh] gap-12"
            >
              <div className="w-full max-w-[280px] space-y-8">
                <motion.button 
                  onClick={fetchData}
                  disabled={loading}
                  whileHover={{ scale: 1.05 }}
                  whileTap={{ scale: 0.95 }}
                  className="w-full group relative aspect-square flex flex-col items-center justify-center gap-6 glass-card rounded-[4rem] border border-white/10 shadow-[0_0_50px_rgba(16,185,129,0.1)] hover:shadow-[0_0_80px_rgba(16,185,129,0.2)] transition-all disabled:opacity-50 overflow-hidden"
                >
                  <div className="absolute inset-0 bg-gradient-to-br from-emerald-500/10 via-transparent to-blue-500/10 opacity-0 group-hover:opacity-100 transition-opacity duration-700" />
                  
                  <div className="relative">
                    <div className="absolute inset-0 bg-emerald-400 blur-2xl opacity-20 group-hover:opacity-40 transition-opacity duration-700" />
                    <div className="p-6 bg-white/5 rounded-[2rem] border border-white/10 relative z-10 group-hover:border-emerald-500/50 transition-colors duration-700">
                      <Cpu className={cn("w-12 h-12 text-emerald-400 transition-all duration-700", loading ? "animate-spin" : "group-hover:scale-110 group-hover:rotate-12")} />
                    </div>
                  </div>

                  <div className="text-center relative z-10">
                    <h3 className="text-2xl font-display font-black tracking-tighter text-white group-hover:text-emerald-400 transition-colors duration-700 uppercase">AI Engine</h3>
                    <div className="flex items-center justify-center gap-2 mt-2">
                      <div className="w-1 h-1 rounded-full bg-emerald-400 animate-pulse" />
                      <span className="text-[8px] font-mono font-bold text-white/20 uppercase tracking-[0.4em]">Ready</span>
                    </div>
                  </div>

                  {loading && (
                    <div className="absolute inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center">
                      <div className="w-12 h-1 bg-emerald-500/20 rounded-full overflow-hidden">
                        <motion.div 
                          className="h-full bg-emerald-500"
                          animate={{ x: [-48, 48] }}
                          transition={{ repeat: Infinity, duration: 1, ease: "linear" }}
                        />
                      </div>
                    </div>
                  )}
                </motion.button>

                <motion.button 
                  onClick={isVoiceActive ? stopVoiceAssistant : startVoiceAssistant}
                  disabled={isVoiceConnecting}
                  whileHover={{ scale: 1.05 }}
                  whileTap={{ scale: 0.95 }}
                  className={cn(
                    "w-full group relative h-24 flex items-center gap-6 glass-card rounded-[2rem] border transition-all overflow-hidden px-8",
                    isVoiceActive ? "border-blue-500/50 shadow-[0_0_30px_rgba(59,130,246,0.2)]" : "border-white/10 hover:border-blue-500/30"
                  )}
                >
                  <div className={cn(
                    "absolute inset-0 bg-gradient-to-r from-blue-500/10 via-transparent to-purple-500/10 transition-opacity duration-700",
                    isVoiceActive ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                  )} />
                  
                  <div className="relative">
                    <div className={cn(
                      "absolute inset-0 bg-blue-400 blur-xl transition-opacity duration-700",
                      isVoiceActive ? "opacity-40" : "opacity-0 group-hover:opacity-20"
                    )} />
                    <div className={cn(
                      "p-3 rounded-xl border relative z-10 transition-all duration-700",
                      isVoiceActive ? "bg-blue-500/20 border-blue-500/50" : "bg-white/5 border-white/10 group-hover:border-blue-500/50"
                    )}>
                      {isVoiceConnecting ? (
                        <RefreshCw className="w-6 h-6 text-blue-400 animate-spin" />
                      ) : isVoiceActive ? (
                        <Volume2 className="w-6 h-6 text-blue-400 animate-pulse" />
                      ) : (
                        <Mic className="w-6 h-6 text-blue-400 group-hover:scale-110 transition-transform" />
                      )}
                    </div>
                  </div>

                  <div className="text-left relative z-10 flex-grow">
                    <h3 className="text-lg font-display font-black tracking-tight text-white uppercase leading-none">Voice AI</h3>
                    <p className={cn(
                      "text-[8px] font-mono font-bold uppercase tracking-[0.3em] mt-2",
                      voiceError ? "text-red-400" : "text-white/20"
                    )}>
                      {voiceError || (isVoiceConnecting ? "Connecting..." : isVoiceActive ? "Listening..." : "Start Assistant")}
                    </p>
                  </div>

                  {isVoiceActive && (
                    <div className="flex gap-1 items-center">
                      {[1, 2, 3].map(i => (
                        <motion.div
                          key={i}
                          animate={{ height: [8, 16, 8] }}
                          transition={{ repeat: Infinity, duration: 0.5, delay: i * 0.1 }}
                          className="w-1 bg-blue-400 rounded-full"
                        />
                      ))}
                    </div>
                  )}
                </motion.button>
              </div>
            </motion.div>
          )}

          {currentPage === 'performance' && (
            <motion.div 
              key="performance"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-12"
            >
              <section className="glass-card rounded-[3.5rem] p-10">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-12">
                  <div className="flex items-center gap-5">
                    <div className="p-4 bg-emerald-500/10 rounded-3xl border border-emerald-500/20">
                      <BarChart3 className="w-6 h-6 text-emerald-400" />
                    </div>
                    <div>
                      <h2 className="text-2xl font-display font-black tracking-tight text-white/90">Performance Metrics</h2>
                      <p className="text-[10px] font-bold text-white/20 uppercase tracking-[0.3em] mt-1">Individual Efficiency Analysis</p>
                    </div>
                  </div>
                </div>

                <div className="space-y-10">
                  {userStats.length > 0 ? userStats.map((user, idx) => (
                    <div key={user.name} className="space-y-4">
                      <div className="flex justify-between items-end px-2">
                        <span className="text-sm font-bold text-white/60 tracking-tight">{user.name}</span>
                        <div className="flex gap-4 text-[10px] font-mono uppercase tracking-widest text-white/20">
                          <span>Work: {formatMinutesToTime(user.net)}</span>
                          <span>Break: {formatMinutesToTime(user.breaks)}</span>
                        </div>
                      </div>
                      <div className="h-3 w-full bg-white/5 rounded-full overflow-hidden flex gap-1 p-0.5">
                        <motion.div 
                          initial={{ width: 0 }}
                          animate={{ width: `${user.total > 0 ? (user.net / user.total) * 100 : 0}%` }}
                          transition={{ duration: 1.5, delay: idx * 0.1 }}
                          className="h-full bg-emerald-500 rounded-full relative group"
                        >
                          <div className="absolute inset-0 bg-gradient-to-b from-white/20 to-transparent opacity-50" />
                          <div className="absolute -top-8 left-1/2 -translate-x-1/2 bg-black text-white text-[8px] px-2 py-1 rounded opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap">
                            Work: {user.total > 0 ? ((user.net / user.total) * 100).toFixed(1) : 0}%
                          </div>
                        </motion.div>
                        <motion.div 
                          initial={{ width: 0 }}
                          animate={{ width: `${user.total > 0 ? (user.breaks / user.total) * 100 : 0}%` }}
                          transition={{ duration: 1.5, delay: idx * 0.1 }}
                          className="h-full bg-amber-500 rounded-full relative group"
                        >
                          <div className="absolute inset-0 bg-gradient-to-b from-white/20 to-transparent opacity-50" />
                          <div className="absolute -top-8 left-1/2 -translate-x-1/2 bg-black text-white text-[8px] px-2 py-1 rounded opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap">
                            Break: {user.total > 0 ? ((user.breaks / user.total) * 100).toFixed(1) : 0}%
                          </div>
                        </motion.div>
                      </div>
                    </div>
                  )) : (
                    <div className="h-80 flex flex-col items-center justify-center text-white/5">
                      <BarChart3 className="w-16 h-16 mb-4 animate-pulse" />
                      <p className="text-lg font-display font-black uppercase tracking-widest">No Data Available</p>
                    </div>
                  )}
                </div>
              </section>
            </motion.div>
          )}

          {currentPage === 'ai' && (
            <motion.div 
              key="ai"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              <section className="glass-card rounded-[3.5rem] p-10 relative overflow-hidden flex flex-col min-h-[600px]">
                <div className="absolute top-0 right-0 w-80 h-80 bg-emerald-500/10 rounded-full -mr-40 -mt-40 blur-[120px]" />
                
                <div className="relative z-10 flex-grow">
                  <div className="flex items-center gap-4 mb-12">
                    <div className="p-3 bg-white/5 rounded-2xl border border-white/10">
                      <Brain className="w-6 h-6 text-emerald-400" />
                    </div>
                    <div>
                      <h2 className="text-2xl font-display font-black tracking-tight text-white/90">AI Intelligence</h2>
                      <p className="text-[10px] font-bold text-white/20 uppercase tracking-widest mt-1">Real-time Analysis</p>
                    </div>
                  </div>
                  
                  {analyzing ? (
                    <div className="space-y-8">
                      {[1, 2, 3, 4].map(i => (
                        <div key={i} className="space-y-3">
                          <div className="h-4 bg-white/5 rounded-full animate-pulse w-full" />
                          <div className="h-4 bg-white/5 rounded-full animate-pulse w-3/4" />
                        </div>
                      ))}
                    </div>
                  ) : analysis ? (
                    <div className="space-y-12">
                      <div className="space-y-8">
                        {analysis.insights.map((insight, idx) => (
                          <motion.div 
                            initial={{ opacity: 0, x: 20 }} 
                            animate={{ opacity: 1, x: 0 }} 
                            transition={{ delay: idx * 0.1 }} 
                            key={idx} 
                            className="flex gap-5 group"
                          >
                            <div className="w-1.5 h-1.5 rounded-full bg-emerald-400 mt-2.5 flex-shrink-0 shadow-[0_0_10px_#34d399]" />
                            <p className="text-sm text-white/50 leading-relaxed group-hover:text-white/80 transition-colors">{insight}</p>
                          </motion.div>
                        ))}
                      </div>
                      
                      <div className="pt-10 border-t border-white/5">
                        <div className="flex items-center gap-3 mb-8">
                          <Lightbulb className="w-5 h-5 text-amber-400" />
                          <h3 className="text-[11px] font-black uppercase tracking-[0.3em] text-white/20">Strategic Recommendations</h3>
                        </div>
                        <div className="space-y-6">
                          {analysis.recommendations.map((rec, idx) => (
                            <motion.div 
                              initial={{ opacity: 0 }}
                              animate={{ opacity: 1 }}
                              transition={{ delay: 0.5 + idx * 0.1 }}
                              key={idx} 
                              className="flex items-start gap-4 p-5 glass rounded-3xl border border-white/5 hover:bg-white/[0.08] transition-all cursor-default"
                            >
                              <ArrowRight className="w-4 h-4 mt-0.5 flex-shrink-0 text-emerald-400" />
                              <span className="text-sm text-white/40 italic leading-relaxed">{rec}</span>
                            </motion.div>
                          ))}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="h-full flex flex-col items-center justify-center text-white/5 italic text-center py-20">
                      <RefreshCw className="w-12 h-12 mb-4 opacity-20" />
                      <p className="text-sm font-bold uppercase tracking-widest">Waiting for Analysis...</p>
                    </div>
                  )}
                </div>
              </section>
            </motion.div>
          )}

          {currentPage === 'reports' && (
            <motion.div 
              key="reports"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-12"
            >
              <section className="glass-card rounded-[3.5rem] p-10">
                <div className="flex items-center gap-5 mb-12">
                  <div className="p-4 bg-blue-500/10 rounded-3xl border border-blue-500/20">
                    <FileText className="w-6 h-6 text-blue-400" />
                  </div>
                  <div>
                    <h2 className="text-2xl font-display font-black tracking-tight text-white/90">Report Center</h2>
                    <p className="text-[10px] font-bold text-white/20 uppercase tracking-[0.3em] mt-1">Data Export & Documentation</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-12">
                  <div className="space-y-4">
                    <label className="text-[10px] font-black text-white/20 uppercase tracking-[0.3em] ml-4">Select Employee</label>
                    <div className="relative">
                      <select 
                        value={selectedUser}
                        onChange={(e) => setSelectedUser(e.target.value)}
                        className="w-full h-16 px-6 glass rounded-2xl text-white/80 font-bold focus:outline-none focus:border-emerald-500/50 transition-all cursor-pointer pr-12"
                      >
                        <option value="Összesített">Összesített Riport</option>
                        {uniqueUsers.map(u => <option key={u} value={u}>{u}</option>)}
                      </select>
                      <div className="absolute right-6 top-1/2 -translate-y-1/2 pointer-events-none text-white/20">
                        <ChevronDown className="w-4 h-4" />
                      </div>
                    </div>
                  </div>
                  <div className="space-y-4">
                    <div className="flex justify-between items-center ml-4">
                      <label className="text-[10px] font-black text-white/20 uppercase tracking-[0.3em]">From</label>
                      {(startDate || endDate) && (
                        <button 
                          onClick={() => { setStartDate(''); setEndDate(''); }}
                          className="text-[9px] font-bold text-emerald-400/50 hover:text-emerald-400 uppercase tracking-widest transition-colors"
                        >
                          Törlés
                        </button>
                      )}
                    </div>
                    <input 
                      type="date"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className="w-full h-16 px-6 glass rounded-2xl text-white/80 font-bold focus:outline-none focus:border-emerald-500/50 transition-all cursor-pointer"
                    />
                  </div>
                  <div className="space-y-4">
                    <label className="text-[10px] font-black text-white/20 uppercase tracking-[0.3em] ml-4">To</label>
                    <input 
                      type="date"
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      className="w-full h-16 px-6 glass rounded-2xl text-white/80 font-bold focus:outline-none focus:border-emerald-500/50 transition-all cursor-pointer"
                    />
                  </div>
                  <div className="flex items-end">
                    <motion.button 
                      onClick={generatePDF}
                      disabled={generatingPDF}
                      whileHover={{ scale: 1.02 }}
                      whileTap={{ scale: 0.98 }}
                      className="w-full h-16 bg-white text-black rounded-2xl font-display font-black text-sm tracking-widest uppercase shadow-2xl hover:bg-emerald-400 transition-colors flex items-center justify-center gap-3 disabled:opacity-50"
                    >
                      {generatingPDF ? (
                        <RefreshCw className="w-5 h-5 animate-spin" />
                      ) : (
                        <Download className="w-5 h-5" />
                      )}
                      {generatingPDF ? 'Generálás...' : 'PDF'}
                    </motion.button>
                  </div>
                </div>

                <div className="glass rounded-[2.5rem] overflow-hidden border border-white/10 bg-black/20 backdrop-blur-2xl shadow-2xl">
                  <div className="overflow-x-auto">
                    <div className="min-w-[800px]">
                      {groupedData.length > 0 ? (
                        <div className="divide-y divide-white/5">
                          {groupedData.map((group) => (
                            <div key={group.label} className="p-0 space-y-0">
                              <div className="flex items-center justify-between bg-white/[0.03] px-8 py-4 border-y border-white/5">
                                <div className="flex items-center gap-3">
                                  {group.type === 'day' ? (
                                    <Calendar className="w-4 h-4 text-emerald-400" />
                                  ) : (
                                    <UserIcon className="w-4 h-4 text-blue-400" />
                                  )}
                                  <h3 className="text-sm font-black text-white/80 uppercase tracking-[0.2em]">{group.label}</h3>
                                </div>
                                <div className="text-[10px] font-mono text-white/20 uppercase tracking-widest">
                                  {group.records.length} bejegyzés
                                </div>
                              </div>
                              <div className="px-4 py-2">
                                <table className="w-full text-left border-collapse">
                                  <thead>
                                    <tr>
                                      <th className="px-6 py-4 text-[9px] font-black text-white/20 uppercase tracking-[0.3em]">Időpont</th>
                                      <th className="px-6 py-4 text-[9px] font-black text-white/20 uppercase tracking-[0.3em]">Dolgozó</th>
                                      <th className="px-6 py-4 text-[9px] font-black text-white/20 uppercase tracking-[0.3em]">Művelet</th>
                                      <th className="px-6 py-4 text-[9px] font-black text-white/20 uppercase tracking-[0.3em] text-right">Nettó</th>
                                      <th className="px-6 py-4 text-[9px] font-black text-white/20 uppercase tracking-[0.3em] text-right">Szünet</th>
                                      <th className="px-6 py-4 text-[9px] font-black text-white/20 uppercase tracking-[0.3em]">Megjegyzés</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-white/5">
                                    {group.records.map((record, idx) => (
                                      <tr key={idx} className="hover:bg-white/[0.03] transition-colors group">
                                        <td className="px-6 py-4 text-white/30 font-mono text-xs">
                                          {record.timestamp.split(/\s+/).slice(1).join(' ') || record.timestamp}
                                        </td>
                                        <td className="px-6 py-4 font-bold text-white/70">{record.userName}</td>
                                        <td className="px-6 py-4 text-white/40 text-xs">{record.action}</td>
                                        <td className="px-6 py-4 font-mono text-right font-bold text-emerald-400">{record.netTime}</td>
                                        <td className="px-6 py-4 font-mono text-right text-white/20">{record.totalBreaks}</td>
                                        <td className="px-6 py-4 text-white/30 text-[10px] italic max-w-[200px] break-words leading-relaxed" title={record.details}>
                                          {record.details}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="py-24 text-center">
                          <div className="inline-flex p-6 bg-white/5 rounded-full mb-6">
                            <FileText className="w-12 h-12 text-white/10" />
                          </div>
                          <p className="text-white/20 font-display font-black uppercase tracking-[0.2em]">Nincs megjeleníthető adat</p>
                          <p className="text-[10px] text-white/10 uppercase tracking-widest mt-2">Próbáld módosítani a szűrőket</p>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {pdfUrl && (
                  <motion.div 
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="p-6 glass border-emerald-500/20 rounded-3xl flex flex-col md:flex-row items-center justify-between gap-4"
                  >
                    <div className="flex items-center gap-3">
                      <div className="p-2 bg-emerald-500/10 rounded-xl">
                        <FileText className="w-5 h-5 text-emerald-400" />
                      </div>
                      <p className="text-sm font-bold text-white/80">A riport elkészült!</p>
                    </div>
                    <a 
                      href={pdfUrl} 
                      download={`riport_${selectedUser.replace(/\s+/g, '_')}.pdf`}
                      className="px-8 py-3 bg-emerald-500 text-white rounded-xl font-bold text-xs uppercase tracking-widest hover:bg-emerald-400 transition-colors"
                    >
                      Kézi letöltés
                    </a>
                  </motion.div>
                )}
              </section>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* Bottom Navigation */}
      <nav className={cn(
        "fixed bottom-8 left-1/2 -translate-x-1/2 z-[100] glass-dark border border-white/10 rounded-[2.5rem] p-2 flex items-center gap-2 shadow-2xl transition-all duration-500",
        showUI ? "translate-y-0 opacity-100" : "translate-y-32 opacity-0"
      )}>
        <NavItem 
          active={currentPage === 'dashboard'} 
          onClick={() => setCurrentPage('dashboard')} 
          icon={<LayoutDashboard className="w-5 h-5" />} 
          label="Dashboard" 
        />
        <NavItem 
          active={currentPage === 'performance'} 
          onClick={() => setCurrentPage('performance')} 
          icon={<BarChart3 className="w-5 h-5" />} 
          label="Performance" 
        />
        <NavItem 
          active={currentPage === 'ai'} 
          onClick={() => setCurrentPage('ai')} 
          icon={<Brain className="w-5 h-5" />} 
          label="AI Intelligence" 
        />
        <NavItem 
          active={currentPage === 'reports'} 
          onClick={() => setCurrentPage('reports')} 
          icon={<FileText className="w-5 h-5" />} 
          label="Reports" 
        />
      </nav>

      <footer className="relative z-10 max-w-7xl mx-auto px-8 py-20 border-t border-white/5 text-center">
        <div className="flex flex-col items-center gap-6">
          <div className="space-y-2">
            <p className="text-[11px] text-white/20 font-black uppercase tracking-[0.4em]">
              Cortado Intelligence System &copy; 2026
            </p>
            <p className="text-[9px] text-white/10 font-bold uppercase tracking-[0.2em]">
              Next-Gen Workforce Analytics • Powered by Gemini AI
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}

function NavItem({ active, onClick, icon, label }: { active: boolean, onClick: () => void, icon: React.ReactNode, label: string }) {
  return (
    <button 
      onClick={onClick}
      title={label}
      className={cn(
        "relative flex flex-col items-center justify-center gap-1.5 px-6 py-3 rounded-2xl transition-all duration-500",
        active ? "text-emerald-400" : "text-white/30 hover:text-white/60"
      )}
    >
      <div className={cn("transition-transform duration-500", active && "scale-110")}>
        {icon}
      </div>
      {active && (
        <motion.div 
          layoutId="nav-active"
          className="absolute inset-0 glass-dark -z-10 rounded-2xl border border-white/10"
          transition={{ type: "spring", bounce: 0.2, duration: 0.6 }}
        />
      )}
    </button>
  );
}

function SummaryBar({ label, value, color, icon, max }: { label: string, value: string, color: string, icon: React.ReactNode, max: number }) {
  const numericValue = parseFloat(value) || 0;
  const percentage = Math.min((numericValue / max) * 100, 100);

  return (
    <div className="space-y-3 group">
      <div className="flex justify-between items-end px-2">
        <div className="flex items-center gap-3">
          <div className={cn("p-2 rounded-lg text-white shadow-lg", color)}>
            {icon}
          </div>
          <span className="text-[10px] font-black text-white/30 uppercase tracking-[0.2em]">{label}</span>
        </div>
        <span className="text-xl font-display font-black tracking-tighter text-white/90">{value} <span className="text-[10px] text-white/20 uppercase font-bold">óra</span></span>
      </div>
      <div className="relative h-2 w-full bg-white/5 rounded-full overflow-hidden p-0.5">
        <motion.div 
          initial={{ width: 0 }}
          animate={{ width: `${percentage}%` }}
          transition={{ duration: 1.5, ease: "circOut" }}
          className={cn("h-full rounded-full relative", color)}
        >
          <div className="absolute inset-0 bg-gradient-to-b from-white/30 to-transparent opacity-50" />
        </motion.div>
      </div>
    </div>
  );
}

function StatCard({ label, value, icon, color }: { label: string, value: string, icon: React.ReactNode, color: string }) {
  return (
    <div className="glass-card p-8 rounded-[3rem] hover:bg-white/[0.08] transition-all group relative overflow-hidden border border-white/5">
      <div className="absolute top-0 right-0 w-32 h-32 bg-white/[0.02] rounded-full -mr-16 -mt-16 transition-transform group-hover:scale-150 duration-700" />
      <div className="relative z-10">
        <div className="flex items-center justify-between mb-8">
          <div className={cn("p-4 rounded-2xl text-white shadow-2xl transition-all duration-500 group-hover:rotate-6", color)}>
            {icon}
          </div>
        </div>
        <p className="text-[10px] font-black text-white/20 uppercase tracking-[0.3em] mb-2">{label}</p>
        <p className="text-3xl font-display font-black tracking-tighter text-white/90">{value}</p>
      </div>
    </div>
  );
}
