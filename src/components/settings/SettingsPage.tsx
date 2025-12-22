import { Settings as SettingsIcon, Globe, Key } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { WordPressSettings } from './WordPressSettings';
import { AISettings } from './AISettings';

export function SettingsPage() {
  return (
    <div className="space-y-6 max-w-4xl">
      <Tabs defaultValue="wordpress" className="w-full">
        <TabsList className="bg-secondary">
          <TabsTrigger value="wordpress" className="flex items-center gap-2">
            <Globe className="w-4 h-4" />
            WordPress
          </TabsTrigger>
          <TabsTrigger value="ai" className="flex items-center gap-2">
            <Key className="w-4 h-4" />
            AI Providers
          </TabsTrigger>
        </TabsList>
        
        <TabsContent value="wordpress" className="mt-6">
          <WordPressSettings />
        </TabsContent>
        
        <TabsContent value="ai" className="mt-6">
          <AISettings />
        </TabsContent>
      </Tabs>
    </div>
  );
}
