import { useState } from 'react';
import { LayoutTemplate, Plus, Edit2, Trash2, Copy, FileText } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useToast } from '@/hooks/use-toast';

interface Template {
  id: string;
  name: string;
  type: 'listicle' | 'howto' | 'review' | 'comparison';
  description: string;
  structure: string;
  itemCount: number;
}

const defaultTemplates: Template[] = [
  {
    id: '1',
    name: 'Gift Guide Listicle',
    type: 'listicle',
    description: 'Perfect for affiliate marketing gift guides',
    structure: 'Intro → Items with descriptions → Conclusion',
    itemCount: 10,
  },
  {
    id: '2',
    name: 'Product Review',
    type: 'review',
    description: 'In-depth single product review',
    structure: 'Overview → Features → Pros/Cons → Verdict',
    itemCount: 1,
  },
  {
    id: '3',
    name: 'How-To Guide',
    type: 'howto',
    description: 'Step-by-step tutorial format',
    structure: 'Introduction → Steps → Tips → Conclusion',
    itemCount: 5,
  },
  {
    id: '4',
    name: 'Product Comparison',
    type: 'comparison',
    description: 'Compare multiple products side by side',
    structure: 'Intro → Products → Comparison Table → Winner',
    itemCount: 3,
  },
];

const typeColors = {
  listicle: 'bg-primary/20 text-primary',
  howto: 'bg-success/20 text-success',
  review: 'bg-warning/20 text-warning',
  comparison: 'bg-accent/20 text-accent',
};

export function Templates() {
  const { toast } = useToast();
  const [templates, setTemplates] = useState<Template[]>(defaultTemplates);
  const [selectedTemplate, setSelectedTemplate] = useState<Template | null>(null);

  const handleDuplicate = (template: Template) => {
    const newTemplate = {
      ...template,
      id: crypto.randomUUID(),
      name: `${template.name} (Copy)`,
    };
    setTemplates([...templates, newTemplate]);
    toast({ title: 'Template duplicated' });
  };

  const handleDelete = (id: string) => {
    setTemplates(templates.filter(t => t.id !== id));
    if (selectedTemplate?.id === id) setSelectedTemplate(null);
    toast({ title: 'Template deleted' });
  };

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
              <Button variant="gradient" size="sm">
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
                      <p className="text-sm text-muted-foreground mt-1">{template.description}</p>
                    </div>
                  </div>
                  <div className="flex gap-2 mt-4">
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
                  <Label className="text-muted-foreground">Structure</Label>
                  <p className="text-sm">{selectedTemplate.structure}</p>
                </div>
                <div>
                  <Label className="text-muted-foreground">Items</Label>
                  <p>{selectedTemplate.itemCount} items per post</p>
                </div>
                <Button variant="gradient" className="w-full mt-4">
                  <Edit2 className="w-4 h-4 mr-2" />
                  Use This Template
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
