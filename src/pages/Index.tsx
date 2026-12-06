import { TopNav } from '@/components/layout/TopNav';
import { Dashboard } from '@/components/dashboard/Dashboard';
import { AllPosts } from '@/components/posts/AllPosts';
import { GenerateForm } from '@/components/generate/GenerateForm';
import { PostPreview } from '@/components/generate/PostPreview';
import { BulkGenerator } from '@/components/bulk/BulkGenerator';
import { Topics } from '@/components/topics/Topics';
import { Templates } from '@/components/templates/Templates';
import { BulkJobHistory } from '@/components/history/BulkJobHistory';
import { SettingsPage } from '@/components/settings/SettingsPage';
import { CreatorConnections } from '@/components/creator/CreatorConnections';
import { useAppStore } from '@/stores/appStore';

export default function Index() {
  const { activeTab } = useAppStore();

  const renderContent = () => {
    switch (activeTab) {
      case 'dashboard':
        return <Dashboard />;
      case 'all-posts':
        return <AllPosts />;
      case 'new-post':
        return (
          <>
            <GenerateForm />
            <PostPreview />
          </>
        );
      case 'bulk-create':
        return <BulkGenerator />;
      case 'topics':
        return <Topics />;
      case 'creator-connections':
        return <CreatorConnections />;
      case 'templates':
        return <Templates />;
      case 'history':
        return <BulkJobHistory />;
      case 'settings':
        return <SettingsPage />;
      default:
        return <Dashboard />;
    }
  };

  return (
    <div className="flex flex-col h-screen w-full overflow-hidden bg-background">
      <TopNav />
      <main className="flex-1 w-full overflow-auto p-6">
        {renderContent()}
      </main>
    </div>
  );
}
