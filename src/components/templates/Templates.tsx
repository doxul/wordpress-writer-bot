import { useState } from 'react';
import { LayoutTemplate, Plus, Edit2, Trash2, Copy, FileText } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { useAppStore } from '@/stores/appStore';
import { TemplateEditor } from './TemplateEditor';
import type { ContentTemplate } from '@/types';

const typeColors: Record<string, string> = {
  listicle: 'bg-primary/20 text-primary',
  listicle_top3: 'bg-primary/20 text-primary',
  listicle_2027: 'bg-primary/20 text-primary',
  howto: 'bg-success/20 text-success',
  review: 'bg-warning/20 text-warning',
  comparison: 'bg-accent/20 text-accent',
  article: 'bg-secondary text-secondary-foreground',
  recipe: 'bg-orange-500/20 text-orange-600',
  infolist: 'bg-blue-500/20 text-blue-600',
  joke: 'bg-red-500/20 text-red-600',
  fashion_news: 'bg-pink-500/20 text-pink-600',
};

export function Templates() {
  const { toast } = useToast();
  const { templates, addTemplate, updateTemplate, removeTemplate } = useAppStore();
  const [selectedTemplate, setSelectedTemplate] = useState<ContentTemplate | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<ContentTemplate | null>(null);

  const handleDuplicate = (template: ContentTemplate) => {
    addTemplate({
      ...template,
      name: `${template.name} (Copy)`,
    });
    toast({ title: 'Template duplicated' });
  };

  const handleDelete = (id: string) => {
    removeTemplate(id);
    if (selectedTemplate?.id === id) setSelectedTemplate(null);
    toast({ title: 'Template deleted' });
  };

  const handleCreateNew = () => {
    setEditingTemplate(null);
    setIsEditing(true);
  };

  const handleEdit = (template: ContentTemplate) => {
    setEditingTemplate(template);
    setIsEditing(true);
  };

  const handleSave = async (templateData: Omit<ContentTemplate, 'id'>) => {
    if (editingTemplate) {
      const ok = await updateTemplate(editingTemplate.id, templateData);
      if (!ok) {
        // Error toast already shown by updateTemplate; keep editor open so the user doesn't lose their work.
        return;
      }
      toast({ title: 'Template updated' });
    } else {
      await addTemplate(templateData);
      toast({ title: 'Template created' });
    }
    setIsEditing(false);
    setEditingTemplate(null);
  };

  const handleCancel = () => {
    setIsEditing(false);
    setEditingTemplate(null);
  };

  if (isEditing) {
    return <TemplateEditor template={editingTemplate} onSave={handleSave} onCancel={handleCancel} />;
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Templates List */}
        <Card className="lg:col-span-2 animate-fade-in">
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <LayoutTemplate className="w-5 h-5" />
                  Content Templates
                </CardTitle>
                <CardDescription>Pre-built formats for your content</CardDescription>
              </div>
              <Button variant="gradient" size="sm" onClick={handleCreateNew}>
                <Plus className="w-4 h-4 mr-2" />
                New Template
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            <div className="grid gap-4 md:grid-cols-2">
              {templates.map((template) => (
                <div
                  key={template.id}
                  onClick={() => setSelectedTemplate(template)}
                  className={`p-4 rounded-lg border cursor-pointer transition-all ${
                    selectedTemplate?.id === template.id
                      ? 'border-primary bg-primary/5'
                      : 'border-border hover:border-muted-foreground/50 hover:bg-secondary/50'
                  }`}
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <Badge className={typeColors[template.type]}>{template.type}</Badge>
                      <h4 className="font-medium mt-2">{template.name}</h4>
                      <p className="text-sm text-muted-foreground mt-1">
                        {template.description || `${template.itemCount} items • ${template.tone} tone`}
                      </p>
                    </div>
                  </div>
                  <div className="flex gap-2 mt-4">
                    <Button size="sm" variant="outline" onClick={(e) => { e.stopPropagation(); handleEdit(template); }}>
                      <Edit2 className="w-3 h-3" />
                    </Button>
                    <Button size="sm" variant="outline" onClick={(e) => { e.stopPropagation(); handleDuplicate(template); }}>
                      <Copy className="w-3 h-3" />
                    </Button>
                    <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); handleDelete(template.id); }}>
                      <Trash2 className="w-3 h-3 text-destructive" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Template Details */}
        <Card variant="glow" className="animate-fade-in" style={{ animationDelay: '100ms' }}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FileText className="w-5 h-5" />
              Template Details
            </CardTitle>
          </CardHeader>
          <CardContent>
            {selectedTemplate ? (
              <div className="space-y-4">
                <div>
                  <Label className="text-muted-foreground">Name</Label>
                  <p className="font-medium">{selectedTemplate.name}</p>
                </div>
                <div>
                  <Label className="text-muted-foreground">Type</Label>
                  <Badge className={typeColors[selectedTemplate.type]}>{selectedTemplate.type}</Badge>
                </div>
                <div>
                  <Label className="text-muted-foreground">Items</Label>
                  <p>{selectedTemplate.itemCount} items per post</p>
                </div>
                <div>
                  <Label className="text-muted-foreground">Tone</Label>
                  <p className="capitalize">{selectedTemplate.tone}</p>
                </div>
                {selectedTemplate.introPrompt && (
                  <div>
                    <Label className="text-muted-foreground">Intro Prompt</Label>
                    <p className="text-sm text-muted-foreground line-clamp-3">{selectedTemplate.introPrompt}</p>
                  </div>
                )}
                {selectedTemplate.productPrompt && (
                  <div>
                    <Label className="text-muted-foreground">Product Prompt</Label>
                    <p className="text-sm text-muted-foreground line-clamp-3">{selectedTemplate.productPrompt}</p>
                  </div>
                )}
                <Button variant="gradient" className="w-full mt-4" onClick={() => handleEdit(selectedTemplate)}>
                  <Edit2 className="w-4 h-4 mr-2" />
                  Edit Template
                </Button>
              </div>
            ) : (
              <div className="h-[250px] flex items-center justify-center text-muted-foreground">
                Select a template to view details
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
