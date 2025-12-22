import { Sidebar } from '@/components/layout/Sidebar';
import { Header } from '@/components/layout/Header';
import { GenerateForm } from '@/components/generate/GenerateForm';
import { PostPreview } from '@/components/generate/PostPreview';
import { BulkGenerator } from '@/components/bulk/BulkGenerator';
import { PostQueue } from '@/components/queue/PostQueue';
import { WordPressSettings } from '@/components/settings/WordPressSettings';
import { AISettings } from '@/components/settings/AISettings';
import { useAppStore } from '@/stores/appStore';

export default function Index() {
  const { activeTab } = useAppStore();

  const renderContent = () => {
    switch (activeTab) {
      case 'generate':
        return (
          <>
            <GenerateForm />
            <PostPreview />
          </>
        );
      case 'bulk':
        return <BulkGenerator />;
      case 'queue':
        return <PostQueue />;
      case 'wordpress':
        return <WordPressSettings />;
      case 'settings':
        return <AISettings />;
      default:
        return <GenerateForm />;
    }
  };

  return (
    <div className="flex h-screen overflow-hidden bg-background">
      <Sidebar />
      <div className="flex-1 flex flex-col overflow-hidden">
        <Header />
        <main className="flex-1 overflow-auto p-6">
          {renderContent()}
        </main>
      </div>
    </div>
  );
}
