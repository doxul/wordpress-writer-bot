CREATE OR REPLACE FUNCTION public.topic_slugify(p_name text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT trim(both '-' from
    regexp_replace(
      regexp_replace(
        translate(
          lower(
            translate(
              coalesce(p_name, ''),
              'ÀÁÂÃÄÅÇÈÉÊËÌÍÎÏÑÒÓÔÕÖØÙÚÛÜÝàáâãäåçèéêëìíîïñòóôõöøùúûüýÿŠšŽžŒœÆæÐðÞþ',
              'AAAAAACEEEEIIIINOOOOOOUUUUYaaaaaaceeeeiiiinoooooouuuuyySszzOoAaDdTt'
            )
          ),
          '''’‘ʼ', ''
        ),
        '[^a-z0-9]+', '-', 'g'
      ),
      '(^-+|-+$)', '', 'g'
    )
  )
$function$;

DELETE FROM public.bio_facts
WHERE field = 'canonical_name'
  AND (
    source <> 'namefix-v3'
    OR subject_name IN (
      'Avi Rothman','Charlie Barnett Comedian','Jake Sully','Mustaine Dave Mustaine',
      'Eva Longoria Longoria','Chris Rock Chris','Janelle Monáe','Ciarán Hinds','Emily Bronte'
    )
  );